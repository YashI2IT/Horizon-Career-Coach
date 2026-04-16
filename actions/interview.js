"use server";

import { db } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import { GoogleGenerativeAI } from "@google/generative-ai";

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// Use the most compatible model
const model = genAI.getGenerativeModel({ model: "gemini-pro" });

// Fallback quiz questions for when AI is unavailable
const getFallbackQuiz = (industry, skills) => {
  return [
    {
      question: "What is the most important skill for career advancement in any industry?",
      options: ["Technical expertise", "Communication skills", "Years of experience", "Educational background"],
      correctAnswer: "Communication skills",
      explanation: "Communication skills are consistently ranked as the most important skill across all industries for career advancement."
    },
    {
      question: "Which approach is most effective for continuous learning in your field?",
      options: ["Only formal education", "Learning from colleagues and mentors", "Reading industry publications only", "Attending conferences exclusively"],
      correctAnswer: "Learning from colleagues and mentors",
      explanation: "Peer learning and mentorship provide practical, real-world insights that complement formal education."
    },
    {
      question: "What is the best way to handle constructive feedback at work?",
      options: ["Ignore it if you disagree", "Accept it gracefully and act on it", "Argue your point immediately", "Ask for written feedback only"],
      correctAnswer: "Accept it gracefully and act on it",
      explanation: "Accepting feedback positively and implementing changes shows professionalism and growth mindset."
    },
    {
      question: "How should you approach a project with unclear requirements?",
      options: ["Start working and figure it out later", "Ask clarifying questions before starting", "Wait for someone else to define it", "Make assumptions and proceed"],
      correctAnswer: "Ask clarifying questions before starting",
      explanation: "Clarifying requirements upfront prevents misunderstandings and ensures project success."
    },
    {
      question: "What is the most effective way to build professional relationships?",
      options: ["Only network during company events", "Be genuine and offer help to others", "Focus solely on senior management", "Connect only with people in your department"],
      correctAnswer: "Be genuine and offer help to others",
      explanation: "Authentic relationships built on mutual support and genuine interest are the strongest and most beneficial."
    },
    {
      question: "How should you handle a situation where you don't know the answer to a question?",
      options: ["Pretend you know and guess", "Admit you don't know and offer to find out", "Change the subject", "Blame lack of information"],
      correctAnswer: "Admit you don't know and offer to find out",
      explanation: "Honesty about knowledge gaps while showing initiative to learn demonstrates integrity and problem-solving skills."
    },
    {
      question: "What is the best approach to time management in a busy work environment?",
      options: ["Work longer hours", "Prioritize tasks based on importance and urgency", "Do everything at once", "Focus only on urgent tasks"],
      correctAnswer: "Prioritize tasks based on importance and urgency",
      explanation: "The Eisenhower Matrix approach of prioritizing by importance and urgency is the most effective time management strategy."
    },
    {
      question: "How should you prepare for a performance review?",
      options: ["Wing it and see what happens", "Document achievements and prepare questions", "Only focus on recent work", "Let your manager do all the talking"],
      correctAnswer: "Document achievements and prepare questions",
      explanation: "Preparation with documented achievements and thoughtful questions shows professionalism and self-awareness."
    },
    {
      question: "What is the most important factor in team collaboration?",
      options: ["Being the smartest person", "Clear communication and shared goals", "Working independently", "Competing with teammates"],
      correctAnswer: "Clear communication and shared goals",
      explanation: "Effective collaboration requires clear communication and alignment on common objectives."
    },
    {
      question: "How should you approach learning new technologies or skills for your role?",
      options: ["Wait for formal training", "Take initiative to learn independently", "Only learn what's required", "Ask others to do it for you"],
      correctAnswer: "Take initiative to learn independently",
      explanation: "Self-directed learning shows initiative and adaptability, key traits for career success."
    }
  ];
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

export async function generateQuiz() {
  const { userId } = await auth();
  if (!userId) throw new Error("Unauthorized");

  const user = await db.user.findUnique({
    where: { clerkUserId: userId },
    select: {
      industry: true,
      skills: true,
    },
  });

  if (!user) throw new Error("User not found");

  const prompt = `
    Generate 10 technical interview questions for a ${
      user.industry
    } professional${
    user.skills?.length ? ` with expertise in ${user.skills.join(", ")}` : ""
  }.
    
    Each question should be multiple choice with 4 options.
    
    Return the response in this JSON format only, no additional text:
    {
      "questions": [
        {
          "question": "string",
          "options": ["string", "string", "string", "string"],
          "correctAnswer": "string",
          "explanation": "string"
        }
      ]
    }
  `;

  try {
    return await retryWithBackoff(async () => {
      const result = await model.generateContent(prompt);
      const response = result.response;
      const text = response.text();
      const cleanedText = text.replace(/```(?:json)?\n?/g, "").trim();
      const quiz = JSON.parse(cleanedText);

      if (!quiz.questions || !Array.isArray(quiz.questions) || quiz.questions.length === 0) {
        throw new Error("Invalid quiz format received");
      }

      return quiz.questions;
    });
  } catch (error) {
    console.error("Quiz generation failed after retries:", error.message);
    console.log("Using fallback quiz questions for", user.industry);
    
    // Return fallback quiz when AI is completely unavailable
    return getFallbackQuiz(user.industry, user.skills);
  }
}

export async function saveQuizResult(questions, answers, score) {
  const { userId } = await auth();
  if (!userId) throw new Error("Unauthorized");

  const user = await db.user.findUnique({
    where: { clerkUserId: userId },
  });

  if (!user) throw new Error("User not found");

  const questionResults = questions.map((q, index) => ({
    question: q.question,
    answer: q.correctAnswer,
    userAnswer: answers[index],
    isCorrect: q.correctAnswer === answers[index],
    explanation: q.explanation,
  }));

  // Get wrong answers
  const wrongAnswers = questionResults.filter((q) => !q.isCorrect);

  // Only generate improvement tips if there are wrong answers
  let improvementTip = null;
  if (wrongAnswers.length > 0) {
    const wrongQuestionsText = wrongAnswers
      .map(
        (q) =>
          `Question: "${q.question}"\nCorrect Answer: "${q.answer}"\nUser Answer: "${q.userAnswer}"`
      )
      .join("\n\n");

    const improvementPrompt = `
      The user got the following ${user.industry} technical interview questions wrong:

      ${wrongQuestionsText}

      Based on these mistakes, provide a concise, specific improvement tip.
      Focus on the knowledge gaps revealed by these wrong answers.
      Keep the response under 2 sentences and make it encouraging.
      Don't explicitly mention the mistakes, instead focus on what to learn/practice.
    `;

    try {
      improvementTip = await retryWithBackoff(async () => {
        const result = await model.generateContent(improvementPrompt);
        return result.response.text().trim();
      });
      console.log(improvementTip);
    } catch (error) {
      console.error("Error generating improvement tip after retries:", error);
      // Provide a generic improvement tip as fallback
      improvementTip = "Focus on strengthening your foundational knowledge and practice explaining technical concepts clearly. Consider reviewing industry best practices and common interview patterns.";
    }
  }

  try {
    const assessment = await db.assessment.create({
      data: {
        userId: user.id,
        quizScore: score,
        questions: questionResults,
        category: "Technical",
        improvementTip,
      },
    });

    return assessment;
  } catch (error) {
    console.error("Error saving quiz result:", error);
    throw new Error("Failed to save quiz result");
  }
}

export async function getAssessments() {
  const { userId } = await auth();
  if (!userId) throw new Error("Unauthorized");

  const user = await db.user.findUnique({
    where: { clerkUserId: userId },
  });

  if (!user) throw new Error("User not found");

  try {
    const assessments = await db.assessment.findMany({
      where: {
        userId: user.id,
      },
      orderBy: {
        createdAt: "asc",
      },
    });

    return assessments;
  } catch (error) {
    console.error("Error fetching assessments:", error);
    throw new Error("Failed to fetch assessments");
  }
}