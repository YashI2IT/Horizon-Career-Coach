"use server";

import { db } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import { GoogleGenerativeAI } from "@google/generative-ai";

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// Use the most compatible model
const model = genAI.getGenerativeModel({ model: "gemini-pro" });

// Enhanced retry function
const retryWithBackoff = async (fn, maxRetries = 2, baseDelay = 500) => {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      console.log(`AI API attempt ${attempt} failed:`, error.message);
      
      if (attempt === maxRetries) {
        throw error;
      }
      
      const delay = baseDelay * attempt + Math.random() * 500;
      console.log(`Retrying in ${delay}ms... (attempt ${attempt}/${maxRetries})`);
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
};

// Fallback cover letter template
const getFallbackCoverLetter = (data, user) => {
  return `# Cover Letter

**${user.name || 'Professional'}**  
**Email:** ${user.email || 'your.email@example.com'}  
**Date:** ${new Date().toLocaleDateString()}

**${data.companyName}**  
**Hiring Manager**

Dear Hiring Manager,

I am writing to express my strong interest in the ${data.jobTitle} position at ${data.companyName}. With ${user.experience || 'several'} years of experience in ${user.industry || 'the industry'}, I am confident that my skills and background make me an ideal candidate for this role.

In my previous roles, I have developed expertise in ${user.skills?.slice(0, 3).join(', ') || 'key areas relevant to this position'}. My professional background includes ${user.bio || 'diverse experience that has prepared me for this opportunity'}.

I am particularly drawn to ${data.companyName} because of your reputation for innovation and excellence. The ${data.jobTitle} position aligns perfectly with my career goals and expertise, and I am excited about the opportunity to contribute to your team's success.

I would welcome the opportunity to discuss how my experience and enthusiasm can benefit ${data.companyName}. Thank you for considering my application. I look forward to hearing from you soon.

Sincerely,  
${user.name || 'Your Name'}`;
};



export async function generateCoverLetter(data) {
  const { userId } = await auth();
  if (!userId) throw new Error("Unauthorized");

  const user = await db.user.findUnique({
    where: { clerkUserId: userId },
  });

  if (!user) throw new Error("User not found");

  const prompt = `
    Write a professional cover letter for a ${data.jobTitle} position at ${
    data.companyName
  }.
    
    About the candidate:
    - Industry: ${user.industry}
    - Years of Experience: ${user.experience}
    - Skills: ${user.skills?.join(", ")}
    - Professional Background: ${user.bio}
    
    Job Description:
    ${data.jobDescription}
    
    Requirements:
    1. Use a professional, enthusiastic tone
    2. Highlight relevant skills and experience
    3. Show understanding of the company's needs
    4. Keep it concise (max 400 words)
    5. Use proper business letter formatting in markdown
    6. Include specific examples of achievements
    7. Relate candidate's background to job requirements
    
    Format the letter in markdown.
  `;

  try {
    const content = await retryWithBackoff(async () => {
      const result = await model.generateContent(prompt);
      const generatedContent = result.response.text().trim();
      
      if (!generatedContent) {
        throw new Error("Empty response from AI");
      }
      
      return generatedContent;
    });

    const coverLetter = await db.coverLetter.create({
      data: {
        content,
        jobDescription: data.jobDescription,
        companyName: data.companyName,
        jobTitle: data.jobTitle,
        status: "completed",
        userId: user.id,
      },
    });

    return coverLetter;
  } catch (error) {
    console.error("Cover letter generation failed after retries:", error.message);
    
    // Use fallback template when AI is unavailable
    const fallbackContent = getFallbackCoverLetter(data, user);
    
    const coverLetter = await db.coverLetter.create({
      data: {
        content: fallbackContent,
        jobDescription: data.jobDescription,
        companyName: data.companyName,
        jobTitle: data.jobTitle,
        status: "completed",
        userId: user.id,
      },
    });

    return coverLetter;
  }
}

export async function getCoverLetters() {
  const { userId } = await auth();
  if (!userId) throw new Error("Unauthorized");

  const user = await db.user.findUnique({
    where: { clerkUserId: userId },
  });

  if (!user) throw new Error("User not found");

  return await db.coverLetter.findMany({
    where: {
      userId: user.id,
    },
    orderBy: {
      createdAt: "desc",
    },
  });
}

export async function getCoverLetter(id) {
  const { userId } = await auth();
  if (!userId) throw new Error("Unauthorized");

  const user = await db.user.findUnique({
    where: { clerkUserId: userId },
  });

  if (!user) throw new Error("User not found");

  return await db.coverLetter.findUnique({
    where: {
      id,
      userId: user.id,
    },
  });
}

export async function deleteCoverLetter(id) {
  const { userId } = await auth();
  if (!userId) throw new Error("Unauthorized");

  const user = await db.user.findUnique({
    where: { clerkUserId: userId },
  });

  if (!user) throw new Error("User not found");

  return await db.coverLetter.delete({
    where: {
      id,
      userId: user.id,
    },
  });
}