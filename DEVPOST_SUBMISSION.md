# Devpost Submission Copy — ScamShield Relay

Paste these sections directly into your **Twilio Voice AI Hackathon** submission on Devpost (replace bracketed placeholders with your live GitHub URL, Twilio US phone number, Render URL, and YouTube demo link before submitting by **Jan 26, 2027 @ 6:30 AM IST**).

---

## Project Title
**ScamShield Relay**

## Tagline (max 60–140 chars)
A real-time Twilio ConversationRelay voice guardian that stops live phone scams, redacts OTPs, and alerts trusted family members.

## Track
**Track 1 — The Voice AI Agent**

## Built With (tags)
`twilio` · `conversation-relay` · `nodejs` · `websockets` · `voice-ai` · `gemini` · `openai` · `anthropic` · `server-sent-events` · `web-audio-api`

---

## Inspiration
Spam-blocking apps only catch numbers already on a blocklist — spoofed caller IDs slip right through. Billions are lost every year to *live* social-engineering phone calls ("Bank Fraud Department", "Digital Arrest / Fake Police", "IRS Gift Cards", and "Hinglish KYC Expiry" threats) targeting older adults and families. We wanted to protect the 30-second moment *during* the call itself, when panic makes it hardest to think clearly.

## What It Does
- **Real-Time Live Call Protection (DTMF `1`):** Listens over **Twilio ConversationRelay** and computes a live `0–100` scam risk score across 7 tactic categories (English + Hinglish code-switched: OTP/credentials, payment pressure, remote access like AnyDesk/TeamViewer, secrecy/isolation, urgency/threats, authority impersonation, emotional family bait).
- **Calm Spoken Interventions & Barge-In Handling:** Streams short, clear spoken guidance via WebSocket tokens, while immediately aborting speech (`AbortController`) whenever the caller interrupts (`interrupt` event).
- **Privacy-First PII Redaction:** Masks OTPs, PINs, CVVs, 12–16 digit card/Aadhaar-like IDs, and SSNs *before* storing transcripts or sending family alerts.
- **Automatic Family Guardian SMS Alerts (DTMF `9` or Risk ≥ 65):** Sends a real **Twilio SMS** with the risk score, tactic summary, and private **Family Safe Word** prompt — plus a real-time **Call Studio Dashboard** via Server-Sent Events (SSE) with a live audio spectrum, risk-over-time sparkline, and printable redacted incident brief.
- **Solo-Judge Scam Rehearsal Mode (DTMF `2`):** Any single judge calling the number can practice responding to a realistic scammer and get coached and scored on safe habits (hang up, call back official number, verify family safe word).
- **False-Positive Protection:** Benign calls like doctor appointment reminders stay `SAFE` (`0–24`).

## How We Built It
- **Zero-dependency Node.js (`>=20`)** server with a spec-compliant **RFC 6455 WebSocket** engine (`setup`, `prompt`, `interrupt`, `dtmf`, `text` streaming tokens, `end` + `handoffData`).
- **Twilio Security & Messaging:** `X-Twilio-Signature` HMAC-SHA1 webhook verification (`timingSafeEqual`) + Twilio Messages REST API for Guardian SMS.
- **Hybrid AI Risk Engine:** Sub-millisecond deterministic guardrails fused with optional structured JSON scoring from **Gemini / OpenAI / Anthropic** (automatic graceful fallback if an API key is absent or times out, so live phone calls never hang).
- **Suno-inspired Obsidian Call Studio UI:** Pure HTML/CSS/JS featuring a live Web Audio API Canvas waveform visualizer, risk-over-time SVG sparkline, persistent bottom call dock, English/Hinglish scenario launcher, and browser microphone testing.
- **11+ automated unit & end-to-end tests** verifying RFC 6455 framing, WebSocket ConversationRelay handshakes, TwiML XML, signature rejection, PII redaction, and false-positive control.

## Challenges We Ran Into
1. **Strict RFC 6455 WebSocket compliance without heavy dependencies:** Writing unit tests against the official RFC 6455 test vector caught both a GUID typo and a trailing CRLF handshake edge case before ever hitting Twilio.
2. **Low-latency turn-taking & barge-in:** Keeping LLM replies concise (1–2 spoken sentences, zero markdown), aborting in-flight requests cleanly on `interrupt`, and guaranteeing offline fallback prevents awkward dead air on a live phone call.
3. **False positives vs. Hinglish scams:** Scammers switch seamlessly between English and Hindi/Hinglish and use plural phrases (`"gift cards"`, `"do not tell"`), so we tuned tactic patterns and verified benign clinic reminders stay at `0`.

## Accomplishments We're Proud Of
- Protecting live callers *without* storing or forwarding actual OTPs/IDs.
- Giving solo judges an unforgettable experience right on one phone number (Press `1` Guard, Press `2` Practice, Press `9` SOS) + a live companion studio dashboard.
- Shipping a clean, zero-install, MIT-licensed codebase that anyone can deploy in 2 minutes.

## What's Next
- Outbound verified-guardian conference bridge so the family member can join the call directly after pressing a link.
- Expanded regional-language scam detectors (Spanish, Tamil, Bengali, Telugu, Marathi).
- Browser WebRTC call simulator option for countries where PSTN dialing costs more.

---

## Try It Live (Fill In Before Submitting)
- **Phone Number to Dial:** `[+1-XXX-XXX-XXXX]` *(Press 1 Guard · Press 2 Practice · Press 9 SOS)*
- **Live Companion Dashboard:** `[https://your-app.onrender.com]`
- **Public GitHub Repo (MIT License):** https://github.com/bidyadharsahu/scamshield-relay
- **Demo Video (<3 min, Public YouTube):** `[https://youtube.com/...]`

---

## Final Pre-Submit Checklist
- [ ] Repo is **public** with `LICENSE` (MIT) and **no `.env` / secrets committed**
- [ ] Render / hosted URL stays awake 24/7 during judging (**Feb 4–16, 2027**)
- [ ] Twilio phone number points `A call comes in` → `POST https://<your-url>/twiml`
- [ ] Test dialing the live number from a real phone **after** deploying
- [ ] Record **under 3-minute** YouTube video showing real call + live dashboard + SMS alert + safe clinic control
- [ ] Submit on Devpost **at least 12 hours before** Jan 26, 2027 @ 6:30 AM IST!
