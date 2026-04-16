"use server";

import { db } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import { GoogleGenerativeAI } from "@google/generative-ai";

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// Use the most compatible model
const model = genAI.getGenerativeModel({ model: "gemini-pro" });

const REQUIRED_FIELDS = [
  "salaryRanges",
  "growthRate",
  "demandLevel",
  "topSkills",
  "marketOutlook",
  "keyTrends",
  "recommendedSkills",
];

// Fallback data for when AI is unavailable
const getFallbackInsights = (industry) => {
  return {
    salaryRanges: [
      { role: "Entry Level", min: 45000, max: 65000, median: 55000, location: "Remote" },
      { role: "Mid Level", min: 65000, max: 95000, median: 80000, location: "Remote" },
      { role: "Senior Level", min: 95000, max: 140000, median: 115000, location: "Remote" },
      { role: "Lead/Manager", min: 120000, max: 180000, median: 150000, location: "Remote" },
      { role: "Director", min: 160000, max: 250000, median: 200000, location: "Remote" }
    ],
    growthRate: 5.2,
    demandLevel: "HIGH",
    topSkills: ["Communication", "Problem Solving", "Leadership", "Technical Skills", "Adaptability"],
    marketOutlook: "POSITIVE",
    keyTrends: ["Remote Work", "AI Integration", "Digital Transformation", "Sustainability", "Data-Driven Decisions"],
    recommendedSkills: ["Digital Literacy", "Data Analysis", "Project Management", "Communication", "Continuous Learning"]
  };
};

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

export const generateAIInsights = async (industry) => {
  const basePrompt = `
    Analyze the current state of the ${industry} industry and provide insights in ONLY the following JSON format:
    {
      "salaryRanges": [
        { "role": "string", "min": number, "max": number, "median": number, "location": "string" }
      ],
      "growthRate": number,
      "demandLevel": "High" | "Medium" | "Low",
      "topSkills": ["skill1", "skill2", "skill3", "skill4", "skill5"],
      "marketOutlook": "Positive" | "Neutral" | "Negative",
      "keyTrends": ["trend1", "trend2", "trend3", "trend4", "trend5"],
      "recommendedSkills": ["skill1", "skill2", "skill3", "skill4", "skill5"]
    }

    Rules:
    - Return ONLY valid JSON. No notes, explanations, markdown, or extra text.
    - Include at least 5 roles in "salaryRanges".
    - Growth rate must be a percentage (number only).
    - Include at least 5 items for topSkills, keyTrends, and recommendedSkills.
  `;

  try {
    return await retryWithBackoff(async () => {
      const result = await model.generateContent(basePrompt);
      let text = result.response?.candidates?.[0]?.content?.parts?.[0]?.text ?? "";

      if (!text) throw new Error("Gemini returned empty response");

      // Clean JSON fences if any
      text = text.replace(/```(?:json)?|```/g, "").trim();

      let insights;
      try {
        insights = JSON.parse(text);
      } catch (err) {
        console.error("Failed to parse AI response:", text);
        throw new Error("AI returned invalid JSON");
      }

      // Validate & repair missing fields
      for (const field of REQUIRED_FIELDS) {
        if (!(field in insights)) {
          console.warn(`Missing field: ${field}, using fallback...`);
          const fallback = getFallbackInsights(industry);
          insights[field] = fallback[field];
        }
      }

      // Convert enum values to match Prisma schema
      if (insights.demandLevel) {
        insights.demandLevel = insights.demandLevel.toUpperCase();
      }
      if (insights.marketOutlook) {
        insights.marketOutlook = insights.marketOutlook.toUpperCase();
      }

      return insights;
    });
  } catch (error) {
    console.error("AI insights generation failed after retries:", error.message);
    console.log("Using fallback insights for", industry);
    
    // Return fallback data when AI is completely unavailable
    return getFallbackInsights(industry);
  }
}

export async function getIndustryInsights() {
  const { userId } = await auth();
  if (!userId) throw new Error("Unauthorized");

  const user = await db.user.findUnique({
    where: { clerkUserId: userId },
    include: { industryInsight: true },
  });

  if (!user) throw new Error("User not found");

  // Use user's industry property (make sure it exists on your user record)
  if (!user.industryInsight) {
    if (!user.industry)
      throw new Error("User industry is not defined, cannot generate insights");

    try {
      const insights = await generateAIInsights(user.industry);

      const industryInsight = await db.industryInsight.create({
        data: {
          industry: user.industry,
          ...insights,
          nextUpdate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
      });

      return industryInsight;
    } catch (error) {
      console.error("Failed to generate insights:", error.message);
      // Still create the insight with fallback data
      const fallbackInsights = getFallbackInsights(user.industry);
      
      const industryInsight = await db.industryInsight.create({
        data: {
          industry: user.industry,
          ...fallbackInsights,
          nextUpdate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
      });

      return industryInsight;
    }
  }

  return user.industryInsight;
}