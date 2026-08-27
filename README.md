# Real Me • DeepMatch

**AI should not replace human connection. It should help people find it.**

Real Me • DeepMatch is a human connection platform that uses AI and WebMCP to help people find others who have lived through similar life experiences.

Instead of matching people by popularity, followers, likes, or engagement, Real Me focuses on what a person is actually going through — or has already gone through.

## WebMCP Challenge

This repository contains the WebMCP-enabled version of Real Me • DeepMatch developed for the WebMCP Challenge.

The original Real Me application existed before the challenge. During the submission period, the project was extended with:

- WebMCP tool discovery and execution
- Consent-aware agent workflows
- Authentication enforcement before sensitive actions
- Agent-accessible DeepMatch execution
- Improved candidate pre-selection
- Contextual AI compatibility analysis
- Graceful handling of temporary AI service limits

## WebMCP tools

The application exposes three WebMCP tools:

### `realme_about`

Explains what Real Me • DeepMatch is and how the platform helps people find meaningful human connections based on similar experiences.

### `realme_start_experience`

Prepares a personal experience for DeepMatch without saving, publishing, or starting matching.

This allows an agent to understand the user's experience before requesting permission to continue.

### `realme_create_deepmatch`

After explicit consent and authentication, securely saves the experience and starts the DeepMatch workflow.

The intended flow is:

**Understand → Prepare → Ask for consent → Authenticate → Save → Match**

## Consent and privacy

Real Me separates different types of consent.

Consent to share an experience is not automatically consent to connect with another person.

The WebMCP flow was designed so that:

- an experience can be prepared without being saved;
- explicit consent is required before submission;
- authentication is required before a personal experience is stored;
- a successful DeepMatch does not automatically connect users;
- the resulting match remains pending until people choose whether to continue.

AI helps discover the connection. Humans decide whether the connection happens.

## DeepMatch validation

During validation, two different authenticated users shared complementary experiences related to relocation and social isolation.

One user was currently experiencing loneliness after moving to a new city and wanted to talk with someone who had already gone through something similar.

The other user had already experienced and overcome a similar situation and wanted to help someone currently going through it.

DeepMatch produced:

**88% compatibility — Strong compatibility**

The system identified:

- isolation after relocation;
- social adaptation;
- exchange of coping strategies;
- complementary experience stages;
- intention to help and receive help.

The match remained pending for human acceptance.

## Matching architecture

DeepMatch uses a multi-stage approach.

1. Real Me analyzes the submitted experience.
2. Eligible experiences are retrieved from the database.
3. A local preliminary ranking reduces the candidate pool.
4. Only the strongest candidates are sent for contextual AI evaluation.
5. The AI selects the most compatible experience.
6. A DeepMatch is created only when the compatibility threshold is met.
7. Human acceptance is still required before connection.

In a validated test, the system evaluated a pool of 42 eligible experiences, pre-selected the five strongest candidates, and produced an 88% final match.

## Technology

- React
- Vite
- JavaScript
- Supabase
- Supabase Authentication
- Supabase Edge Functions
- WebMCP
- Groq
- `openai/gpt-oss-20b`
- Netlify
- OpenAI GPT for AI-assisted development

## Live application

The production application is available at:

https://realme-deepmatch.netlify.app

## Local setup

Install dependencies:

```bash
npm install
```

Create a local `.env` file based on `.env.example`:

```env
VITE_SUPABASE_URL=YOUR_SUPABASE_PROJECT_URL
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_SUPABASE_PUBLISHABLE_KEY
```

Then start the development server:

```bash
npm run dev
```

## WebMCP local testing

WebMCP tools can be discovered in a compatible browser environment through `document.modelContext`.

Example:

```js
const tools = await document.modelContext.getTools()
tools.map((tool) => tool.name)
```

Expected tools:

```text
realme_about
realme_create_deepmatch
realme_start_experience
```

## Security

Do not commit secrets to this repository.

Keep private:

- `.env`
- Supabase service-role or secret keys
- Groq API keys
- private backend credentials

Only public frontend configuration placeholders belong in `.env.example`.

## Project philosophy

Real Me is not intended to become another AI chatbot.

The AI understands experiences and helps discover compatibility, but the destination is human-to-human connection.

**AI finds the bridge. Humans decide whether to cross it.**

## License

This project is released under the MIT License. See the `LICENSE` file for details.
