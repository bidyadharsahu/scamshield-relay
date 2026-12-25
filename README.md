# ScamShield Relay

> **"Your parents shouldn't have to decide in 30 seconds whether 'their bank' on the phone is real."**

**ScamShield Relay** is a real-time **Twilio ConversationRelay** voice AI guardian that listens during suspicious calls, detects social-engineering tactics as they unfold, coaches callers calmly with low-latency spoken interventions, redacts sensitive numbers (OTPs, cards, Aadhaar/SSN), and alerts a trusted family guardian automatically via **Twilio SMS** and a live **Guardian Dashboard**.

Built for the **Twilio Voice AI Hackathon** (Track 1: *The Voice AI Agent*).

---

## Why This Matters

- Call-blocking apps only stop numbers *already* on a spam list — spoofed caller IDs slip right through.
- **ScamShield Relay protects the live conversation itself:**
  - **7 Social-Engineering Detectors (English + Hinglish):** OTP/Credential Requests, Unusual Payment Demands (gift cards/crypto/wire/UPI), Remote Device Takeover (AnyDesk/TeamViewer), Secrecy/Isolation ("digital arrest", "kisi ko mat batana", "don't hang up"), Urgency/Legal Threats, Authority Impersonation (IRS/FBI/CBI/RBI/TRAI/Bank), and Emotional Family Bait.
  - **Hybrid AI Risk Fusion:** Combines `<1ms` deterministic guardrails with optional structured JSON risk scoring from Gemini / OpenAI / Anthropic so subtle paraphrased scams still trigger alerts.
  - **False-Positive Protection:** Routine doctor/clinic reminders stay `SAFE` (`0–24`).
  - **Privacy-First PII Redaction:** OTPs, 12–16 digit IDs/cards, and SSNs are masked *before* transcript storage or SMS alerts, and counted in live telemetry.
  - **Suno-Inspired Obsidian Call Studio:** Live Web Audio API waveform visualizer, animated risk ring, risk-over-time sparkline, persistent bottom call dock, Scenario Library, Guardian Alert Log, and printable Safety Brief.
  - **Family Safe Word:** A private household word verified during emergencies.
  - **Solo-Judge Interactive Rehearsal Mode (Press `2`):** A single caller can test live barge-in, scoring, and coaching right over the phone — plus a built-in Browser Voice & Scenario Simulator!

> **Hackathon Lock Reminder:** Do not modify your submitted public repo, YouTube video, or hosted URL after **January 25, 2027 @ 5:00 PM PT (Jan 26, 2027 @ 6:30 AM IST)**. Fork/copy the repo if you want to continue iterating afterward. See [DEVPOST_SUBMISSION.md](./DEVPOST_SUBMISSION.md) for copy-paste submission text.

---

## Architecture

```text
Caller / Judge Phone
       │
       ▼ (PSTN Voice)
Twilio Phone Number (+1 US Voice)
       │  POST /twiml  (X-Twilio-Signature verified in prod)
       ▼
<Connect><ConversationRelay url="wss://.../ws" interruptible="true" dtmfDetection="true" /></Connect>
       │
       ▼ (RFC 6455 WebSocket JSON: setup, prompt, interrupt, dtmf, text tokens)
ScamShield Relay (Zero-dependency Node.js >=20)
  ├── scamEngine.js     (<1ms tactic detector + 0–100 risk score + PII redaction)
  ├── llm.js            (Gemini / OpenAI / Anthropic + instant offline fallback + AbortSignal barge-in)
  ├── twilio.js         (TwiML builder, HMAC-SHA1 validator, Guardian SMS REST alert)
  └── sessionStore.js   (Live SSE broadcast to Guardian Web Dashboard)
       │
       ├──► Twilio SMS API ──► Trusted Family Guardian Phone
       └──► SSE /api/events ─► Real-Time Guardian Dashboard (Risk Gauge, Red Flags, Export Report)
```

---

## Quick Start (Zero Dependencies!)

Requires **Node.js 20+** — no `npm install` required.

```bash
cp .env.example .env
node src/server.js
```

Open **http://localhost:3000** to launch the live **Guardian Dashboard & Scam Simulator**.

Run the full automated test suite (RFC 6455 WebSocket framing, scam detection, false-positive guardrails, HMAC signature validation, and end-to-end live ConversationRelay call simulation):

```bash
node --test test/*.test.js
```

---

## Connect to a Real Twilio Phone Number (24/7 Demo)

1. Copy `.env.example` to `.env` and fill in:
   - `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER` (your US `+1` Voice number)
   - `GUARDIAN_PHONE_NUMBER` (verified/trusted phone number to receive alerts)
   - Optional: `GEMINI_API_KEY`, `OPENAI_API_KEY`, or `ANTHROPIC_API_KEY` (the server works even without one and falls back seamlessly on timeouts)
2. Expose locally via **ngrok** for testing:
   ```bash
   ngrok http 3000
   ```
   Or deploy 1-click to **Render** using the included `render.yaml` (`VALIDATE_TWILIO_SIGNATURE=true` enabled automatically).
3. In **Twilio Console → Phone Numbers → Manage → Active Numbers → (your number) → Voice Configuration**:
   - **A call comes in:** Webhook → `https://<your-public-domain>/twiml` → **HTTP POST**
4. Dial your Twilio number:
   - **Press `1`** (or speak naturally) for **Live Scam Guard Mode**
   - **Press `2`** (or say *"practice"*) for **Interactive Scam Rehearsal Mode**
   - **Press `9`** anytime for **Immediate Guardian SOS SMS + Safe Hangup**

---

## 90-Second Demo Video Script (For Devpost)

1. **0:00–0:15 (Hook):** *"Fraud systems stop payments you didn't make. ScamShield Relay protects the 30-second phone call where someone tries to trick your parents into giving up their savings."*
2. **0:15–0:40 (Live Call):** Dial the Twilio number on speakerphone while showing the Guardian Dashboard side-by-side. Deliver the *Bank OTP* or *Digital Arrest* script. Show the risk gauge spike past 65, OTP auto-redact to `[CODE-REDACTED]`, and the calm spoken AI intervene.
3. **0:40–1:00 (Barge-In + SMS Alert):** Interrupt the AI mid-sentence to prove ConversationRelay `interrupt` handling cancels speech immediately, then show the **Guardian SMS alert** arriving on the family phone.
4. **1:00–1:20 (False-Positive Proof + Export):** Trigger *Real Doctor Clinic Reminder* → stays `SAFE`. Download the redacted JSON incident report (with India `1930` / US `ReportFraud.ftc.gov` info).
5. **1:20–1:30 (Close):** Explain Twilio ConversationRelay + open-source MIT repo + real-world safety impact.

---

## License

MIT — see [LICENSE](./LICENSE).
