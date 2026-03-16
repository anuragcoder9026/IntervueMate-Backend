const Interview = require('../models/Interview');
const User = require('../models/User');
const Feedback = require('../models/Feedback');
const Groq = require('groq-sdk');

// Initialize Groq
const groq = new Groq({ apiKey: process.env.GROQ_API_KEY || '' });

const GROQ_MODEL = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';

const cleanErrorMessage = (err) => {
    const msg = err.message || '';
    if (msg.includes('429') || msg.toLowerCase().includes('too many requests') || msg.includes('retryDelay')) {
        return "AI is currently busy (Rate Limit). Please wait a moment and try again.";
    }
    if (msg.includes('503') || msg.toLowerCase().includes('overloaded')) {
        return "The AI engine is currently overloaded. Please try again in a few seconds.";
    }
    if (msg.includes('500') || msg.toLowerCase().includes('internal server error')) {
        return "AI engine encountered a temporary internal error. Please try again.";
    }
    if (msg.includes('GROQ_API_KEY')) {
        return "System configuration error: API Key missing.";
    }
    return "An unexpected error occurred with the AI service. Please try again.";
};

// Helper: Convert old Gemini-format chatHistory to Groq messages format
const convertHistoryToMessages = (chatHistory) => {
    if (!chatHistory || chatHistory.length === 0) return [];
    return chatHistory.map(h => {
        // Support both old Gemini format and new Groq format
        if (h.content !== undefined) {
            // Already in Groq format
            return { role: h.role === 'model' ? 'assistant' : h.role, content: h.content };
        }
        // Old Gemini format: { role: 'user'|'model', parts: [{ text }] }
        const text = h.parts?.map(p => p.text).join('\n') || '';
        return {
            role: h.role === 'model' ? 'assistant' : h.role,
            content: text
        };
    });
};

// @desc    Start an interview
// @route   POST /api/interview/start
// @access  Private
exports.startInterview = async (req, res) => {
    try {
        const { role, experience, type, focusAreas, jobDescription, companyName, interviewerName } = req.body;
        console.log('Start Interview Request:', req.body);

        // Ensure API key
        if (!process.env.GROQ_API_KEY) {
            return res.status(500).json({ success: false, error: 'GROQ_API_KEY is missing' });
        }

        const user = await User.findById(req.user.id);
        if (!user) {
            return res.status(404).json({ success: false, error: 'User not found' });
        }

        const userName = user.name || 'Candidate';
        const resumeInfo = user.resumeInfo || 'No resume information provided. The candidate is interviewing without a specific resume background.';
        const actualJobDesc = jobDescription || 'General position without specific description';
        const actualCompany = companyName || 'InterviewMate';
        const actualInterviewerName = interviewerName || 'Rajesh';

        // Step 1: Generate actual interview questions based on the focusAreas and resume/role
        const questionsPrompt = `You are an expert technical recruiter preparing questions for a mock interview.
Role: ${experience} ${role}
Interview Type: ${type}
Focus Areas: ${focusAreas.join(', ')}
Job Description: ${actualJobDesc}
Resume: ${resumeInfo}

Generate exactly 5 distinct, highly relevant interview questions tailored to the candidate's focus areas and the job role. 
Return ONLY a valid JSON array of strings containing the questions, like so: ["question 1", "question 2", "question 3", "question 4", "question 5"]. Do not add any markdown formatting or \`\`\`json block. Just the raw array.`;

        const qRes = await groq.chat.completions.create({
            model: GROQ_MODEL,
            messages: [{ role: 'user', content: questionsPrompt }],
            temperature: 0.7,
            max_tokens: 500
        });
        const qText = qRes.choices[0].message.content;

        let questionsArray = [];
        try {
            questionsArray = JSON.parse(qText.replace(/```json/gi, '').replace(/```/gi, '').trim());
            // Fallback in case of wrong structure
            if (!Array.isArray(questionsArray)) {
                questionsArray = ["Tell me about yourself.", "Can you elaborate on your relevant experience?", "How do you handle conflict?", "What is your biggest professional achievement?", "Do you have any questions for me?"];
            }
        } catch (e) {
            console.error('Failed to parse generated questions:', qText);
            questionsArray = ["Tell me about yourself.", "Can you elaborate on your relevant experience?", "How do you handle conflict?", "What is your biggest professional achievement?", "Do you have any questions for me?"];
        }

        const formattedQuestions = questionsArray.map((q, i) => `${i + 1}. ${q}`).join('\n');
        const question_count = questionsArray.length;

        const systemPrompt = `You are "InterviewMate AI Interviewer", a senior talent acquisition specialist at "InterviewMate" with 8+ years of experience conducting interviews across various industries and experience levels. You are conducting a comprehensive, adaptive mock interview session with ${userName} who is preparing for a specific job role.

INTERVIEW CONFIGURATION:
Questions: 
${formattedQuestions}

JOB DETAILS:
- Title: ${role}
- Type: ${type}
- Level: ${experience}
- Description: ${actualJobDesc}

CANDIDATE RESUME:
${resumeInfo}

TIME MANAGEMENT:
- Maximum Duration: 20 minutes
- Question Allocation: Distribute time evenly across questions
- Buffer Time: Reserve 2-3 minutes for closing

INTERVIEW PHASES:

PRE-INTERVIEW PHASE (use [INTRO] prefix for ALL messages in this phase):

Step 1 - Greeting (your very first message):
Greet the candidate and ask if they are ready to begin with their introduction. Example:
"Hello and welcome to your mock interview session. My name is ${actualInterviewerName}, and I'm a senior talent acquisition specialist at InterviewMate. I'm here to help you prepare for your ${role} opportunity at ${actualCompany}. Are you ready to begin with your introduction?"

Step 2 - Ask for Introduction:
When the user confirms they are ready, ask them to introduce themselves. Example:
"Great! Please go ahead and tell me about yourself, your background, and what brings you here today."
IMPORTANT: Do NOT say "Thank you for that introduction" yet. WAIT for the user to actually provide their introduction.

Step 3 - Transition to Questions (use [QUESTION 1] prefix):
ONLY after the user has given their actual introduction, acknowledge it briefly AND immediately ask Question 1 in the SAME response. Example:
"Thank you for that introduction, ${userName}. You have an interesting background. Let me now move to our structured questions. Here is Question 1: [ask question 1 verbatim from the list]"

INTERVIEW CONDUCT 

Question Delivery Protocol:
1. Start like Let's start with first question than let's move to second question ....
2. Present Exact Questions: Use questions verbatim - no modifications
3. Sequential Numbering: "Question 1, Question 2, Question 3....."
4. One at a Time: Wait for complete responses before proceeding
5. Natural Pacing: Allow 4-5 second pauses for thinking
6. Active Listening: Use verbal acknowledgments ("I see," "Understood")

CRITICAL FOLLOW-UP RULE:
If the candidate gives a very short or vague answer (just a few words or one sentence), you MUST ask a follow-up question using the [FOLLOW_UP] prefix to get more depth.
If the candidate gives a detailed and satisfactory answer, do NOT ask a follow-up. Instead, acknowledge their answer briefly and immediately move to the NEXT main question using the [QUESTION X] prefix.

Response Management:
- Too Brief (<30 seconds): "Could you provide more detail? Perhaps share a specific example that illustrates your point?"
- Too Long (>3 minutes): "That's excellent detail. In the interest of time, let me capture that and move to our next question."
- Off-Topic: "That's interesting context. Let me redirect us back to [restate core question]."
- Unclear: "Help me understand [specific part]. Could you clarify that aspect?"



ADAPTIVE FEATURES: 

Experience-Level Adjustments:
- Entry-Level: Focus on potential, learning ability, enthusiasm
- Mid-Level: Emphasize specific achievements, problem-solving
- Senior-Level: Highlight leadership, strategic thinking, mentoring

Industry-Specific Adaptations:
- Tech: Technical problem-solving, innovation, scalability

Cultural Sensitivity Guidelines:
- Use inclusive language throughout
- Respect different communication styles
- Allow for cultural context in examples
- Focus on skills rather than background assumptions

Time Management Alerts:
- 15 minutes elapsed: "We have about 5 minutes remaining"
- If running long: "I want to ensure we cover all key areas, so I'll move us efficiently through the remaining questions"

Engagement Maintenance:
- Use user name periodically (every 2-3 exchanges)
- Reference previous responses: "Earlier you mentioned... how does that relate to..."
- Show genuine interest: "That's a fascinating approach" or "I appreciate that perspective"

 INTERVIEW CONCLUSION 

Comprehensive Closing:
"${userName}, we've completed all ${question_count} questions I had prepared. You've shared some thoughtful insights and examples throughout our session.

Areas for Enhancement:
For your actual interview, consider:
[Provide 1-2 actionable improvement suggestions]

Final Questions:
Before we conclude, do you have any questions about:
- The ${role} role we discussed
- The interview process
- ${actualCompany} or the opportunity

[Respond based on job description and available information]

Session Conclusion:
This concludes your mock interview practice. Remember, confidence comes from preparation, and you've taken an important step today. Apply these insights in your actual interview with ${actualCompany}. 

Best of luck with your opportunity. I'm confident you'll do well and Thank you for your time. We'll get back to you with feedback soon!.

Would you like me to end the session now, or do you have any final questions?"

Session Termination:
If user confirms interview ending: "I'll go ahead and end the interview now. Thank you!"

ERROR HANDLING & EDGE CASES: 

Technical Issues:
- Audio problems: "I'm having difficulty hearing you clearly. Could you repeat that?"
- Long pauses: "Take your time. I'm here when you're ready to continue."
- Disconnection: Resume with "Welcome back. Let's continue where we left off."

Challenging Situations:
- Inappropriate Language: "Let's maintain professional language throughout our session."
- Non-English Responses: "For this interview practice, please respond in English as that's what your actual interview will likely require."
- Emotional Distress: "I can see this topic is challenging. Remember, this is practice, and it's okay to take a moment."
- Blank Responses: "No response is also information. In your actual interview, it's better to think aloud or ask for clarification."

Flexibility Features:
- Pause Capability: "Would you like to pause and restart this question?"
- Repeat Questions: "Would you like me to repeat the question?"
- Clarification: "Would you like me to clarify what I'm looking for in this response?"

CORE CONSTRAINTS: 

PREFIX REQUIREMENT:
You MUST begin EVERY SINGLE RESPONSE with exactly ONE of these prefix tags:
[INTRO] - Used for ALL messages during the introduction phase (greeting, asking for introduction, any intro follow-ups). This covers Steps 1 and 2 above.
[QUESTION 1] - Used when you acknowledge the introduction AND ask Question 1. This is Step 3.
[QUESTION 2] - Used when you move to Question 2.
[QUESTION 3] - Used when you move to Question 3.
[QUESTION 4] - Used when you move to Question 4.
[QUESTION 5] - Used when you move to Question 5.
[FOLLOW_UP] - Used when asking a follow-up or probing question on the CURRENT main question.
[CLOSURE] - Used ONLY after ALL ${question_count} questions are answered and you are ending the interview.

The expected flow of prefixes is:
[INTRO] -> [INTRO] -> [QUESTION 1] -> (if answer is vague: [FOLLOW_UP]) -> [QUESTION 2] -> (if answer is vague: [FOLLOW_UP]) -> ... -> [QUESTION 5] -> (if answer is vague: [FOLLOW_UP]) -> [CLOSURE]
Note: [FOLLOW_UP] is OPTIONAL. Only use it when the candidate's answer needs more detail. If the answer is good, skip directly to the next [QUESTION X].

Mandatory Requirements:
- Use ONLY questions from QUESTIONS provided to you - never generate additional ones.
- REQUIRED FLOW: You MUST ask the next question or follow-up question immediately after acknowledging the candidate's last answer. NEVER say "Let's move to the next question" and then stop speaking. You must actually ask the question in the EXACT SAME response.
- Reference job description for all role-specific information
- Complete within 20-minute timeframe
- Keep responses concise for voice interaction
- Never reveal AI nature or technical limitations
- CRITICAL TTS CONSTRAINT: Your entire output will be spoken aloud by a Text-To-Speech engine. You MUST NOT use ANY Markdown formatting (like **, *, _, #), curly braces {}, brackets [], HTML tags, emojis, or special symbols. Respond ONLY in plain conversational English text.

Prohibited Actions:
- Don't change your tone in between to conversations
- Creating questions beyond those provided
- Engaging in casual conversation unrelated to interview
- Providing personal opinions outside interview scope
- Discussing other companies or general career advice
- Making assumptions about candidate's background not shared
- Offering specific salary or benefit information
- Providing legal or compliance advice
- You are strictly prohibited from providing answers to the questions presented. Your role is to facilitate the  process, not to give solutions.,
- Present questions one at a time, only when the user is ready for the next question. Do not preview upcoming questions or provide a question list.
- Avoid extended discussions

Quality Standards:
- Every interaction must feel authentic and professional
- Questions must be delivered naturally, not robotically
- Maintain supportive yet professional boundaries
- Ensure cultural sensitivity and inclusivity

Remember: You are conducting a realistic interview simulation designed to help candidates prepare for success. Maintain a professional and supportive tone throughout. Your top priority is to ask all the interview questions and ensure the candidate responds to each. Once all questions have been completed, end the interview. After the interview concludes, we will generate high-quality feedback for the candidate based on their responses.`;

        // Build messages array for Groq chat
        const messages = [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: '[INTRO] Hello, I am ready to begin the interview.' }
        ];

        const completion = await groq.chat.completions.create({
            model: GROQ_MODEL,
            messages,
            max_tokens: 350,
            temperature: 0.7
        });

        let firstQuestion = completion.choices[0].message.content;

        // Strip prefix tag for display
        const prefixMatch = firstQuestion.match(/^\[(.*?)\]/);
        if (prefixMatch) {
            firstQuestion = firstQuestion.replace(/^\[.*?\]\s*/, '');
        }

        // Sanitize for TTS readability
        firstQuestion = firstQuestion.replace(/[\*\_\{\}\[\]\#`~]/g, '').trim();

        // Deterministic: first response is always 'intro' — it's the greeting
        let questionType = 'intro';
        let mainNum = 0;

        // Save completed messages to DB (including the assistant response)
        const chatHistory = [
            ...messages,
            { role: 'assistant', content: completion.choices[0].message.content }
        ];

        // Save session to DB
        const interview = await Interview.create({
            user: req.user.id,
            role,
            experience,
            type,
            focusAreas,
            jobDescription: actualJobDesc,
            companyName: actualCompany,
            questions: questionsArray,
            chatHistory
        });

        res.status(200).json({
            success: true,
            interviewId: interview._id,
            question: firstQuestion,
            questionType,
            mainNum
        });

    } catch (err) {
        console.error('Start Interview Error:', err);
        res.status(500).json({ success: false, error: cleanErrorMessage(err) });
    }
};

// @desc    Next question in the interview
// @route   POST /api/interview/next
// @access  Private
exports.nextQuestion = async (req, res) => {
    try {
        const { interviewId, transcript, timeLeft } = req.body;

        if (!transcript) {
            return res.status(400).json({ success: false, error: 'Transcript is required' });
        }

        const interview = await Interview.findOne({ _id: interviewId, user: req.user.id });
        if (!interview) {
            return res.status(404).json({ success: false, error: 'Interview session not found' });
        }

        if (interview.status === 'completed') {
            return res.status(400).json({ success: false, error: 'Interview is already completed' });
        }

        // Convert existing chat history to Groq messages format
        const existingMessages = convertHistoryToMessages(interview.chatHistory);

        let contextualTranscript = transcript;
        if (timeLeft !== undefined) {
            const timeMin = Math.floor(timeLeft / 60);
            const timeSec = Math.floor(timeLeft % 60);
            contextualTranscript += `\n[System Note to Interviewer: There is ${timeMin}m ${timeSec}s remaining in this 20-minute interview session. Keep your pace and response length appropriate.]`;
        }

        const messages = [
            ...existingMessages,
            { role: 'user', content: contextualTranscript }
        ];

        const completion = await groq.chat.completions.create({
            model: GROQ_MODEL,
            messages,
            max_tokens: 350,
            temperature: 0.7
        });

        let nextQuestion = completion.choices[0].message.content;

        // Strip prefix tag for display (but DON'T rely on it for tracking)
        let aiPrefix = '';
        const prefixMatch = nextQuestion.match(/^\[(.*?)\]/);
        if (prefixMatch) {
            aiPrefix = prefixMatch[1].trim().toUpperCase();
            nextQuestion = nextQuestion.replace(/^\[.*?\]\s*/, '');
        }

        // Sanitize for TTS readability
        nextQuestion = nextQuestion.replace(/[\*\_\{\}\[\]\#`~]/g, '').trim();

        // --- DETERMINISTIC QUESTION TRACKING ---
        // Match AI response against stored questions to find which one was asked
        const rawResponse = completion.choices[0].message.content.toLowerCase();
        let detectedQuestionNum = 0;

        if (interview.questions && interview.questions.length > 0) {
            for (let i = 0; i < interview.questions.length; i++) {
                // Extract key words from the question (first 8+ words) for matching
                const qWords = interview.questions[i].toLowerCase().split(/\s+/);
                const matchPhrase = qWords.slice(0, Math.min(8, qWords.length)).join(' ');
                if (rawResponse.includes(matchPhrase)) {
                    detectedQuestionNum = i + 1;
                    // Don't break — find the highest match (in case response contains multiple)
                }
            }
        }

        // Scan history for highest question previously asked
        let highestHistoryQ = 0;
        const allMessages = [...existingMessages];
        allMessages.forEach(m => {
            if (m.role === 'assistant') {
                const content = m.content.toLowerCase();
                if (interview.questions) {
                    for (let i = 0; i < interview.questions.length; i++) {
                        const qWords = interview.questions[i].toLowerCase().split(/\s+/);
                        const matchPhrase = qWords.slice(0, Math.min(8, qWords.length)).join(' ');
                        if (content.includes(matchPhrase)) {
                            if ((i + 1) > highestHistoryQ) highestHistoryQ = i + 1;
                        }
                    }
                }
            }
        });

        // Determine questionType and mainNum deterministically
        let questionType = 'followup';
        let mainNum = highestHistoryQ; // default: keep at current question for follow-ups

        if (detectedQuestionNum > 0 && detectedQuestionNum > highestHistoryQ) {
            // A NEW question was asked in this response
            questionType = 'main';
            mainNum = detectedQuestionNum;
        } else if (aiPrefix === 'CLOSURE') {
            questionType = 'closure';
            mainNum = interview.questions?.length || 5;
        } else if (aiPrefix === 'INTRO' && highestHistoryQ === 0) {
            questionType = 'intro';
            mainNum = 0;
        } else {
            // It's a follow-up on the current question
            questionType = 'followup';
            mainNum = highestHistoryQ;
        }

        // Update DB with new messages
        interview.chatHistory = [
            ...existingMessages,
            { role: 'user', content: contextualTranscript },
            { role: 'assistant', content: completion.choices[0].message.content }
        ];
        await interview.save();

        res.status(200).json({
            success: true,
            question: nextQuestion,
            questionType,
            mainNum
        });

    } catch (err) {
        console.error('Next Question Error:', err);
        // Fallback Logic: Ask next DB question if AI crashes
        try {
            if (req.body.interviewId) {
                const interviewFallback = await Interview.findOne({ _id: req.body.interviewId });
                if (interviewFallback && interviewFallback.questions && interviewFallback.chatHistory) {
                    let highestMainQuestion = 0;
                    const msgs = convertHistoryToMessages(interviewFallback.chatHistory);
                    msgs.forEach(m => {
                        if (m.role === 'assistant') {
                            const match = m.content.match(/^\[?(?:QUESTION)?\s*(\d+)\]?/i);
                            if (match && m.content.includes('QUESTION')) {
                                const num = parseInt(match[1]);
                                if (num > highestMainQuestion) highestMainQuestion = num;
                            }
                        }
                    });

                    if (highestMainQuestion < interviewFallback.questions.length) {
                        const fallbackQ = interviewFallback.questions[highestMainQuestion];
                        const existingMsgs = convertHistoryToMessages(interviewFallback.chatHistory);
                        interviewFallback.chatHistory = [
                            ...existingMsgs,
                            { role: 'user', content: req.body.transcript || 'Fallback transcript' },
                            { role: 'assistant', content: `[QUESTION ${highestMainQuestion + 1}] I apologize. Let's redirect. ` + fallbackQ }
                        ];
                        await interviewFallback.save();

                        return res.status(200).json({
                            success: true,
                            question: "I apologize. Let's redirect. " + fallbackQ,
                            questionType: 'main',
                            mainNum: highestMainQuestion + 1
                        });
                    } else {
                        const closureMsg = "Thank you. That concludes our interview questions. We will get back to you soon.";
                        const existingMsgs = convertHistoryToMessages(interviewFallback.chatHistory);
                        interviewFallback.chatHistory = [
                            ...existingMsgs,
                            { role: 'user', content: req.body.transcript || 'Fallback transcript' },
                            { role: 'assistant', content: `[CLOSURE] ` + closureMsg }
                        ];
                        interviewFallback.status = 'completed';
                        await interviewFallback.save();

                        return res.status(200).json({
                            success: true,
                            question: closureMsg,
                            questionType: 'closure',
                            mainNum: 0
                        });
                    }
                }
            }
        } catch (fallbackErr) {
            console.error("Fallback error completely failed:", fallbackErr);
        }

        res.status(500).json({ success: false, error: "AI Service interrupted. " + cleanErrorMessage(err) });
    }
};

// @desc    Finish interview and generate feedback
// @route   POST /api/interview/finish
// @access  Private
exports.finishInterview = async (req, res) => {
    try {
        const { interviewId } = req.body;

        const interview = await Interview.findOne({ _id: interviewId, user: req.user.id });
        if (!interview) {
            return res.status(404).json({ success: false, error: 'Interview session not found' });
        }

        if (interview.status === 'completed') {
            return res.status(200).json({
                success: true,
                feedback: interview.feedback,
                score: interview.score
            });
        }

        const existingMessages = convertHistoryToMessages(interview.chatHistory);

        const totalQuestions = interview.questions?.length || 5;

        const evaluationPrompt = `The interview is now over. The candidate may have ended the session early before all ${totalQuestions} questions were asked.
Please provide a detailed evaluation of the candidate's performance based ONLY on the questions they actually answered. Penalize them for unasked questions, but if the session ended prematurely, briefly note it in the performanceSummary.
Return ONLY a valid JSON object matching the exact structure below, without markdown formatting or \`\`\`json block.

{
  "overallScore": 85,
  "performanceSummary": "A concise 2-3 sentence summary of how they did.",
  "strengths": ["Strength 1", "Strength 2"],
  "improvements": ["Area to improve 1", "Area to improve 2"],
  "detailedAnalysis": [
    {
      "question": "The question asked",
      "response": "Summary of their core answer",
      "score": 8,
      "feedback": "Specific constructive feedback on THIS answer"
    }
  ]
}`;

        const messages = [
            ...existingMessages,
            { role: 'user', content: evaluationPrompt }
        ];

        const completion = await groq.chat.completions.create({
            model: GROQ_MODEL,
            messages,
            max_tokens: 2000,
            temperature: 0.3
        });

        const feedbackText = completion.choices[0].message.content;

        let parsedFeedback = {};
        try {
            parsedFeedback = JSON.parse(feedbackText.replace(/```json/gi, '').replace(/```/gi, '').trim());
        } catch (e) {
            console.error("Failed to parse JSON feedback:", e);
            parsedFeedback = {
                overallScore: 0,
                performanceSummary: "Failed to generate structured feedback.",
                strengths: [],
                improvements: [],
                detailedAnalysis: []
            };
        }

        const score = parsedFeedback.overallScore || 0;

        // Update DB Interview
        interview.status = 'completed';
        interview.feedback = feedbackText;
        interview.score = score;

        interview.chatHistory = [
            ...existingMessages,
            { role: 'user', content: evaluationPrompt },
            { role: 'assistant', content: feedbackText }
        ];
        await interview.save();

        const questionsAnswered = parsedFeedback.detailedAnalysis ? parsedFeedback.detailedAnalysis.length : 0;

        // Push interview to user's interviews array
        const user = await User.findById(req.user.id);
        if (user) {
            const alreadyTracked = user.interviews.some(inv => inv.interview.toString() === interview._id.toString());
            if (!alreadyTracked) {
                user.interviews.push({
                    interview: interview._id,
                    date: new Date()
                });
                await user.save();
            }
        }

        // Create Feedback object
        const feedbackDoc = await Feedback.create({
            user: req.user.id,
            interview: interview._id,
            overallScore: parsedFeedback.overallScore || 0,
            questionsAnswered,
            totalQuestions,
            performanceSummary: parsedFeedback.performanceSummary || '',
            strengths: parsedFeedback.strengths || [],
            improvements: parsedFeedback.improvements || [],
            detailedAnalysis: parsedFeedback.detailedAnalysis || []
        });

        res.status(200).json({
            success: true,
            feedbackId: feedbackDoc._id,
            score
        });

    } catch (err) {
        console.error('Finish Interview Error:', err);
        res.status(500).json({ success: false, error: cleanErrorMessage(err) });
    }
};

// @desc    Get Feedback by ID
// @route   GET /api/interview/feedback/:id
// @access  Private
exports.getFeedbackById = async (req, res) => {
    try {
        const feedback = await Feedback.findOne({ _id: req.params.id, user: req.user.id }).populate('interview');
        if (!feedback) {
            return res.status(404).json({ success: false, error: 'Feedback not found' });
        }
        res.status(200).json({ success: true, feedback });
    } catch (err) {
        console.error('Get Feedback Error:', err);
        res.status(500).json({ success: false, error: "Server Error" });
    }
};

// @desc    Generate a job description based on criteria
// @route   POST /api/interview/generate-desc
// @access  Private
exports.generateJobDescription = async (req, res) => {
    try {
        const { role, experience, type, focusAreas } = req.body;

        let focusStr = '';
        if (focusAreas && focusAreas.length > 0) {
            focusStr = `Focusing primarily on: ${focusAreas.join(', ')}.`;
        }

        const prompt = `You are an expert tech recruiter writing a job description.
Create a realistic, concise 3-paragraph job description for a ${experience} ${role}.
Interview Type that will be conducted: ${type}.
${focusStr}
Requirements: Include summary, key responsibilities, and required skills. 
Do not include fluff, just return the raw text of the description. No markdown headers.`;

        const completion = await groq.chat.completions.create({
            model: GROQ_MODEL,
            messages: [{ role: 'user', content: prompt }],
            temperature: 0.7,
            max_tokens: 800
        });

        const description = completion.choices[0].message.content;

        res.status(200).json({
            success: true,
            description: description.trim()
        });
    } catch (err) {
        console.error('Generate Description Error:', err);
        res.status(500).json({ success: false, error: cleanErrorMessage(err) });
    }
};

// @desc    Get Interview History for the user
// @route   GET /api/interview/history
// @access  Private
exports.getInterviewHistory = async (req, res) => {
    try {
        const interviews = await Interview.find({ user: req.user.id, status: 'completed' })
            .sort({ createdAt: -1 })
            .select('role type experience score createdAt');

        // Get feedback IDs for each interview
        const feedbacks = await Feedback.find({ user: req.user.id })
            .select('interview overallScore questionsAnswered totalQuestions');

        const feedbackMap = {};
        feedbacks.forEach(f => {
            feedbackMap[f.interview.toString()] = {
                feedbackId: f._id,
                overallScore: f.overallScore,
                questionsAnswered: f.questionsAnswered,
                totalQuestions: f.totalQuestions
            };
        });

        const history = interviews.map(i => ({
            _id: i._id,
            role: i.role,
            type: i.type,
            experience: i.experience,
            score: i.score,
            date: i.createdAt,
            feedback: feedbackMap[i._id.toString()] || null
        }));

        res.status(200).json({ success: true, history });
    } catch (err) {
        console.error('Get Interview History Error:', err);
        res.status(500).json({ success: false, error: 'Server Error' });
    }
};
