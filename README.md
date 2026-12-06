# 🚀 Ancore

> **An intelligent English learning companion powered by AI.**

Ancore helps learners build, retain, and actively use English vocabulary through AI-assisted learning, adaptive reviews, and interactive quizzes. Rather than being a simple vocabulary notebook, Ancore creates a personalized learning experience that continuously adapts to each learner's progress.

---

## ✨ Features

### 📚 Smart Vocabulary Management

- Add words manually or paste directly from **Cambridge Dictionary**.
- AI automatically extracts and generates:
  - Definitions
  - Pronunciations
  - Example sentences
  - Synonyms & antonyms
  - CEFR level
  - Usage notes

- Organize vocabulary with tags, notes, highlights, and mastery levels.

### 🧠 Intelligent Review System

- Personalized review sessions powered by spaced repetition.
- AI generates contextual review hints to reinforce memory.
- Interactive review cards with progress tracking.
- Adaptive scheduling based on mastery level and previous review performance.

### 🎯 Adaptive Quiz Engine

- Multiple question types, including:
  - Definition → Word
  - Fill in the Blank
  - Word → Synonym
  - Matching

- AI generates quiz questions from your own vocabulary.
- Retry mode for incorrectly answered questions.
- Detailed quiz statistics and learning progress.

### 💬 AI English Tutor

Practice English naturally with an AI assistant.

- Writing refinement
- Conversation practice
- Grammar explanations
- Speaking suggestions
- Context-aware feedback

### 📈 Personalized Learning

- Vocabulary mastery tracking
- Review history
- Study session analytics
- Daily learning goals
- Progress statistics

---

## 🖼️ Preview

| Dashboard                                        | Review                                        | Quiz                                        | AI Chat                                        |
| ------------------------------------------------ | --------------------------------------------- | ------------------------------------------- | ---------------------------------------------- |
| ![alt text](/public/images/ancore-dashboard.png) | ![alt text](/public/images/ancore-review.png) | ![alt text](/public/images/ancore-quiz.png) | ![alt text](/public/images/ancore-ai-chat.png) |

---

## 🛠️ Tech Stack

### Frontend

- Next.js
- React
- TypeScript
- Tailwind CSS
- Framer Motion
- TanStack Query

### Backend

- Next.js API Routes
- Prisma ORM
- PostgreSQL
- NextAuth

### AI

- OpenAI API

---

## 📂 Project Structure

```text
.
├── app/
│   ├── (auth)/            # Authentication routes
│   ├── (root)/            # Main application pages
│   ├── api/               # API routes
│   ├── services/          # Server-side services
│   └── providers.tsx
│
├── components/
│   ├── add-word/          # Add word workflow
│   ├── review/            # Review sessions
│   ├── quizzes/           # Quiz system
│   ├── talk/              # AI conversation
│   ├── notes/             # Vocabulary notes
│   ├── word-card/         # Review & quiz cards
│   ├── word-list/         # Vocabulary management
│   ├── home/              # Landing/dashboard
│   ├── layout/            # Layout components
│   ├── shared/            # Shared business components
│   └── ui/                # Reusable UI components
│
├── lib/
│   ├── actions/           # Server Actions
│   ├── ai-prompts/        # AI prompt templates
│   ├── constants/
│   ├── hooks/
│   ├── validators/
│   ├── pusher/
│   ├── generated/
│   └── utils/
│
├── prisma/
│   ├── schema.prisma
│   └── migrations/
│
├── public/
│   ├── images/
│   ├── lottie/
│   ├── sounds/
│   └── videos/
│
├── db/                    # Database utilities
└── ...
```

---

## 🚀 Getting Started

Clone the repository

```bash
git clone https://github.com/levanthien1812/ancore.git
```

Install dependencies

```bash
npm install
```

Configure environment variables

```bash
cp .env.example .env
```

Start the development server

```bash
npm start
```

---

## 🎯 Vision

Learning vocabulary should be more than memorizing word lists.

Ancore aims to become a personal AI learning companion that helps users **discover**, **remember**, and **use** new vocabulary confidently through intelligent assistance and adaptive learning.

---

## 📄 License

MIT
## AI usage and credits

From the web directory, run `npx prisma migrate deploy` against the target database and deploy the web backend before shipping the updated mobile client. The migration adds the credit ledger, account overrides, and response cache. It preserves existing learning records and legacy quota history. Old request counts do not carry into credit balances.

| Environment variable | Default |
| --- | --- |
| `AI_QUOTA_MODE` | `ENFORCED`. `SOFT_LIMIT` warns while allowing personal overages. `MONITOR_ONLY` records personal usage without warnings. |
| `AI_DAILY_ALLOWANCE` | 50 credits at midnight UTC, with no rollover |
| `AI_CREDITS_WORD_AUTOFILL`, `AI_CREDITS_WORD_ENRICHMENT`, `AI_CREDITS_REVIEW_HINT` | 2, 1, 1 |
| `AI_CREDITS_QUIZ_GENERATION`, `AI_CREDITS_TALK_RESPONSE`, `AI_CREDITS_DISTRACTOR_GENERATION` | 5 per ten quiz words, 2 per reply, 1 per standalone generation. Transcription and Word of the Day use zero user credits. |
| `AI_DAILY_SPEND_MICROS`, `AI_MONTHLY_SPEND_MICROS` | 5,000,000 and 100,000,000 microdollars ($5 and $100) |
| `AI_REQUESTS_PER_MINUTE`, `AI_FAILURES_PER_FIVE_MINUTES` | 12 requests and 5 provider failures per account |
| `AI_USER_CONCURRENCY`, `AI_GLOBAL_CONCURRENCY` | 3 active requests per account and 12 application-wide. Talk allows one reply or transcription at a time per account. |
| `AI_TRANSCRIPTION_RESERVE_MICROS` | 100,000 microdollars reserved per upload |

Keep `OPENAI_API_KEY` on the backend. The models and USD rates are configured in `lib/ai-usage/config.ts`. Provider prompt-cache tokens and application response-cache hits are tracked independently. Spending is attributed to the UTC day and month when the request began. If the provider gives no billing data after an ambiguous failure or interruption, the reserved estimate counts toward spending. Transcription reserves an estimate and settles from the reported duration. The backend caps upload size before forwarding audio and checks duration when the provider reports it, so a long compressed recording can exceed the estimate.

With an Auth.js session for a database user whose role is `admin`, call `GET /api/admin/ai-usage?days=30` for feature, user, model, status, token, cost, and cache summaries with recent request metadata. Add `userId` to scope the activity report. The spending totals remain application-wide. Use `PATCH /api/admin/ai-usage` with JSON `{ "userId": "...", "allowance": 75 }` to override an account allowance, or set `allowance` to `null` to restore the default. Overrides apply on the next credit read or admission.

The existing authenticated review reminder job also removes expired cache entries and short-lived result receipts. Expired reservations are recovered on later requests even without a scheduled job. Cached results are scoped to the account, except the level-based Word of the Day, which is system-funded and shared.

OpenAI lists January 14, 2027 for retirement of the current text model snapshots and February 26, 2027 for Whisper. [OpenAI API deprecations](https://developers.openai.com/api/docs/deprecations)

To run the accounting integration tests, migrate a disposable PostgreSQL database and point `AI_USAGE_TEST_DATABASE_URL` to it. Run `npx tsx --test lib/ai-usage/service.test.ts` from `web/`. The suite uses simulated provider responses.
