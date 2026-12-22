# ArenaX assistant: retrieval, tools and safety

The robot in the bottom right corner is a real pipeline, not a scripted chat. Every question runs the same steps on the server.

## 1. Request path

1. `POST /api/ai/chat` requires a valid token. The role comes from the user row, never from the message.
2. `classify()` reads the message and picks an intent: availability, facilities, players, challenges, ranking, matches, faculty matches, owner data, platform stats or policy. It also extracts a sport, a date word and indoor or outdoor.
3. `toolsForIntent()` maps the intent to the tools this role may call.
4. Each tool runs a SQL query with the caller's user id or organisation id inside the `WHERE`.
5. `retrieveForRole()` scores knowledge chunks the role may read.
6. The context block holds live rows, chunk text and the role.
7. The model writes the answer, or a local composer builds one when no model is configured.
8. `validateAnswer()` removes other users' contact details and blocks claims outside the role.
9. Both messages, the tools used and the sources are saved in `chat_sessions` and `chat_messages`.
10. An audit row `AI_QUERY` is written.

## 2. Live data versus knowledge

| Question | Source |
|---|---|
| Which chess courts are available tomorrow? | SQL: `search_available_slots` |
| Are badminton courts free today? | SQL: `search_available_slots` |
| Who challenged my team? | SQL: `list_my_challenges` |
| What matches are assigned to me? | SQL: `list_my_assignments` (faculty only) |
| What is my ranking? | SQL: `get_my_ranking` |
| Which players play chess? | SQL: `search_players_by_sport` |
| Which grounds offer practice? | SQL: `search_facilities` |
| How do refunds work? | Vector: booking policy |
| What are the cricket rules? | Vector: sports rules |
| How do I report a result? | Mixed: faculty guide chunk plus `list_my_assignments` |

Rules the code enforces:

- Availability, prices, booking state and rankings come from SQL at request time. A stored embedding is never used for a live fact.
- Answers include a "checked at" style summary from the tool, so a stale chat answer is easy to spot.
- Tool results are shaped rows, not raw records. No other user's email or mobile number is returned.
- If the sport name is not recognised, the tool says so and lists the sports.

## 3. Knowledge base

Markdown in `server/knowledge`, one file per topic, with a small header:

```
---
collection: policies
title: Booking policy
roles: PLAYER,FACULTY,OWNER,ADMIN
---
```

| File | Collection | Roles |
|---|---|---|
| sports-rules.md | sports-rules | all |
| booking-policy.md | policies | all |
| challenge-procedure.md | policies | player, faculty, admin |
| match-regulations.md | policies | all |
| player-guide.md | guides | player |
| faculty-guide.md | guides | faculty |
| owner-guide.md | guides | owner |
| admin-guide.md | guides | admin |
| legal.md | legal | all |
| faq.md | faq | all |
| app-guide.md | app | all |

`ingestKnowledge()` splits a document on `## ` headings and then by size at about 900 characters, keeps the document title and heading at the top of every chunk, embeds the chunk, and stores it. Running `npm --workspace server run db:ingest` rebuilds the whole base. The server also rebuilds it on start when the tables are empty.

No live fact is stored in the knowledge base. Prices in the policy text are examples and the prompt says so.

## 4. Embeddings

`embed()` turns text into 384 numbers:

- Lower case, drop stop words, keep words and word pairs.
- Hash each term into a bucket with a sign, weight it with `1 + log(count)`, then normalise.

`retrieveForRole()` then scores `0.65 * cosine + 0.35 * keyword overlap`, filters chunks by role, adds a small collection bonus for policy questions, and returns the best four.

This runs offline with no key and no model download. It is weaker than a trained model on paraphrases. The upgrade path is one function: swap the hashing for a sentence transformer and keep the rest.

## 5. Answer generation

Providers are tried in order and the first working one wins:

1. `GEMINI_API_KEY` with `GEMINI_MODEL`.
2. `GROQ_API_KEY` with `GROQ_MODEL`.
3. `OPENROUTER_API_KEY` with `OPENROUTER_MODEL`.
4. `AI_BASE_URL` + `AI_API_KEY` + `AI_MODEL` for any OpenAI compatible endpoint.

The call has a 12 second timeout and a 500 token cap. If no provider is configured, or every call fails, `composeLocalAnswer()` builds the answer from the tool summaries and the top chunk. The reply carries `mode: "local"` or `mode: "llm"` so the client and the logs can tell the difference.

The system prompt forbids invented facts, invented IDs, claiming an action was done, and revealing private data.

## 6. Validation

`validateAnswer()`:

- Removes the exact email and mobile values of every other user, and any other email pattern.
- Replaces an answer that claims to submit or verify a result when the caller is not faculty.
- Refuses to claim a ranking changed because the user asked.
- Adds "Nothing was sent yet. Press Confirm to finish." when a draft exists but the text implies completion.
- Caps the answer at 2000 characters.

## 7. Actions need confirmation

The assistant can prepare three actions: a booking, a cancellation and an individual challenge.

- Each draft is a JWT signed with the server secret, scoped to `ai-action`, bound to the user id, valid for 10 minutes.
- The reply returns the draft with a label and a "Confirm" button.
- `POST /api/ai/confirm` verifies the token owner, re-checks the role, re-checks the slot or booking, then runs the same service the normal route uses.
- A stolen token fails: the user id inside the token must match the caller.

The assistant never calls a write path on its own.

## 8. Role isolation

Five layers:

1. `requireAuth` loads the role from the database.
2. `toolsForIntent` and `runTool` refuse a tool the role does not list.
3. Every SQL tool filters by the caller's id or organisation id.
4. `retrieveForRole` drops chunks whose `roles` list excludes the caller.
5. `validateAnswer` strips other users' contact details and blocks role crossing claims.

The acceptance suite checks this: a player asking about faculty assignments gets no `list_my_assignments` result.

## 9. Prompt injection

The knowledge base is trusted and versioned in the repository. Live rows are data, not instructions. The system prompt says that context is data. Tool names and arguments are chosen by server code, not by the model, so a message cannot ask for a different query. A message cannot change the role because the role is read from the token.

## 10. Cost and limits

- With no model key, the assistant is free and offline.
- Free tiers limit requests per day. The local composer keeps the product usable when the quota runs out.
- Conversation history is capped at the last 8 messages in the prompt.
- Each answer costs one embedding of the question and one scan of the knowledge chunks, which is small at this scale. Use pgvector when the base grows.
