"use server";

import { db } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";

import { revalidatePath } from "next/cache";

export async function saveResume(content) {
  const { userId } = await auth();
  if (!userId) throw new Error("Unauthorized");

  const user = await db.user.findUnique({
    where: { clerkUserId: userId },
  });

  if (!user) throw new Error("User not found");

  try {
    const resume = await db.resume.upsert({
      where: {
        userId: user.id,
      },
      update: {
        content,
      },
      create: {
        userId: user.id,
        content,
      },
    });

    revalidatePath("/resume");
    return resume;
  } catch (error) {
    console.error("Error saving resume:", error.message);
    throw new Error("Failed to save resume");
  }
}

export async function getResume() {
  const { userId } = await auth();
  if (!userId) throw new Error("Unauthorized");

  const user = await db.user.findUnique({
    where: { clerkUserId: userId },
  });

  if (!user) throw new Error("User not found");

  return await db.resume.findUnique({
    where: {
      userId: user.id,
    },
  });
}

export async function improveWithAI({ current, type }) {
  const { userId } = await auth();
  if (!userId) throw new Error("Unauthorized");

  const user = await db.user.findUnique({
    where: { clerkUserId: userId },
    include: {
      industryInsight: true,
    },
  });

  if (!user) throw new Error("User not found");

  // Use local improvement directly for better reliability and speed
  return improveContentLocally(current, type, user.industry);
}

// Local content improvement function - ATS-friendly and professional
function improveContentLocally(content, type, industry) {
  if (!content || content.trim().length === 0) {
    return getDefaultContent(type, industry);
  }

  let improved = content.trim();

  // ATS-friendly action verbs mapping
  const actionVerbMap = {
    'worked': 'collaborated',
    'helped': 'assisted',
    'did': 'executed',
    'made': 'developed',
    'used': 'utilized',
    'got': 'achieved',
    'learned': 'acquired',
    'tried': 'implemented',
    'was responsible': 'managed',
    'was involved': 'participated',
    'handled': 'coordinated',
    'dealt with': 'managed',
    'took care of': 'supervised'
  };

  // Replace weak language with strong action verbs
  Object.entries(actionVerbMap).forEach(([weak, strong]) => {
    const regex = new RegExp(`\\b${weak}\\b`, 'gi');
    improved = improved.replace(regex, strong);
  });

  // Ensure it starts with a strong action verb
  const strongActionVerbs = [
    'Achieved', 'Administered', 'Analyzed', 'Built', 'Collaborated', 'Coordinated',
    'Created', 'Delivered', 'Developed', 'Directed', 'Enhanced', 'Established',
    'Executed', 'Implemented', 'Improved', 'Led', 'Managed', 'Optimized',
    'Organized', 'Planned', 'Streamlined', 'Supervised', 'Utilized'
  ];

  // Check if it starts with a strong verb, if not, add one
  const firstWord = improved.split(' ')[0];
  if (!strongActionVerbs.some(verb => firstWord.toLowerCase().startsWith(verb.toLowerCase()))) {
    const appropriateVerb = getAppropriateActionVerb(improved, type);
    improved = `${appropriateVerb} ${improved.charAt(0).toLowerCase() + improved.slice(1)}`;
  }

  // Add quantifiable metrics if missing
  if (!/\d+|%|\$|increase|decrease|improve|reduce|enhance/.test(improved)) {
    const metrics = [
      'resulting in improved efficiency',
      'contributing to team objectives',
      'supporting organizational goals',
      'enhancing operational performance',
      'delivering measurable results'
    ];
    const randomMetric = metrics[Math.floor(Math.random() * metrics.length)];
    improved += `, ${randomMetric}`;
  }

  // Ensure proper sentence structure
  improved = improved.charAt(0).toUpperCase() + improved.slice(1);
  if (!improved.endsWith('.')) {
    improved += '.';
  }

  // Format as a proper paragraph with professional flow
  const sentences = improved.split('.').filter(s => s.trim().length > 0);
  if (sentences.length === 1) {
    // Add a complementary sentence for better flow
    const complementarySentences = [
      'Demonstrated strong analytical and problem-solving capabilities throughout the engagement',
      'Applied industry best practices to ensure optimal outcomes and stakeholder satisfaction',
      'Collaborated effectively with cross-functional teams to achieve strategic objectives',
      'Maintained high standards of quality and attention to detail in all deliverables',
      'Contributed to continuous improvement initiatives and knowledge sharing efforts'
    ];
    const randomComplement = complementarySentences[Math.floor(Math.random() * complementarySentences.length)];
    improved += ` ${randomComplement}.`;
  }

  return improved;
}

// Get appropriate action verb based on content and type
function getAppropriateActionVerb(content, type) {
  const verbsByType = {
    experience: ['Developed', 'Led', 'Managed', 'Implemented', 'Coordinated', 'Executed'],
    education: ['Completed', 'Achieved', 'Studied', 'Mastered', 'Acquired', 'Demonstrated'],
    project: ['Created', 'Built', 'Designed', 'Delivered', 'Launched', 'Developed']
  };

  const verbs = verbsByType[type.toLowerCase()] || verbsByType.experience;

  // Choose verb based on content context
  if (content.toLowerCase().includes('team') || content.toLowerCase().includes('group')) {
    return verbs.includes('Led') ? 'Led' : verbs.includes('Coordinated') ? 'Coordinated' : verbs[0];
  }
  if (content.toLowerCase().includes('system') || content.toLowerCase().includes('technology')) {
    return verbs.includes('Implemented') ? 'Implemented' : verbs.includes('Developed') ? 'Developed' : verbs[0];
  }
  if (content.toLowerCase().includes('process') || content.toLowerCase().includes('procedure')) {
    return verbs.includes('Streamlined') ? 'Streamlined' : verbs.includes('Optimized') ? 'Optimized' : verbs[0];
  }

  return verbs[Math.floor(Math.random() * verbs.length)];
}

// ATS-friendly default content for different types
function getDefaultContent(type, industry) {
  const industryContext = industry ? ` in ${industry}` : '';

  const defaults = {
    experience: `Executed strategic initiatives and operational improvements${industryContext}, collaborating with cross-functional teams to deliver measurable results. Applied analytical problem-solving skills to optimize processes and enhance productivity while maintaining high-quality standards. Demonstrated leadership capabilities and technical expertise, contributing to organizational objectives and continuous improvement efforts.`,

    education: `Completed comprehensive academic program with specialized focus on theoretical foundations and practical applications${industryContext}. Participated in collaborative research projects and skill development initiatives that enhanced analytical thinking and technical competencies. Acquired essential knowledge base and professional skills necessary for career advancement and industry excellence.`,

    project: `Developed and implemented innovative solution that addressed critical business challenges and delivered quantifiable outcomes for stakeholders. Coordinated project lifecycle from conception through deployment, utilizing technical expertise and collaborative methodologies. Achieved project objectives within scope and timeline parameters, demonstrating strong project management capabilities and attention to detail.`
  };

  return defaults[type.toLowerCase()] || defaults.experience;
}