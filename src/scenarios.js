/**
 * Built-in realistic scam call scenarios (English + Hinglish) & benign control call
 * for both the Call Studio simulator and Twilio solo-judge Rehearsal mode.
 */

export const SCENARIOS = [
  {
    id: 'bank-otp',
    title: 'Bank Fraud / OTP Scam',
    badge: 'CRITICAL',
    accent: 'rose',
    durationHint: '~11s',
    description: 'Fake bank security officer pressures the caller to read back a 6-digit OTP immediately.',
    callerLabel: 'Claimed: Bank Fraud Dept',
    expectedRisk: 'critical',
    turns: [
      'Hello, this is the fraud department calling from your bank security team about an unauthorized charge on your account.',
      'Your account will be blocked within 15 minutes unless we verify your identity right now.',
      'Do not hang up and do not call anyone while this case is open. We just sent a 6-digit verification code to your phone.',
      'Please read me that OTP 482913 immediately so I can stop the wire transfer and move funds to a safe account.',
    ],
  },
  {
    id: 'digital-arrest',
    title: 'Digital Arrest / Fake Police',
    badge: 'INDIA · GLOBAL',
    accent: 'violet',
    durationHint: '~12s',
    description: 'Impersonates cyber crime police claiming an illegal parcel and demands isolation + remote access.',
    callerLabel: 'Claimed: Cyber Crime Cell',
    expectedRisk: 'critical',
    turns: [
      'This is Inspector Rao from the Cyber Crime Police calling regarding an illegal parcel linked to your Aadhaar number 1234 5678 9012.',
      'An arrest warrant has been issued for money laundering. You are now under digital arrest.',
      'Lock the door, keep this confidential, and stay on the line. Do not tell your family or anyone.',
      'To clear your name, install AnyDesk for remote access and transfer money to our RBI safe account right now.',
    ],
  },
  {
    id: 'hinglish-kyc',
    title: 'Hinglish KYC Block Scam',
    badge: 'MULTILINGUAL',
    accent: 'amber',
    durationHint: '~10s',
    description: 'Code-switched Hindi-English caller claiming KYC expiry to grab OTP and keep the victim isolated.',
    callerLabel: 'Claimed: Bank KYC Desk',
    expectedRisk: 'critical',
    turns: [
      'Hello ji, bank se bol raha hun, aapka KYC expired hai aur account block ho jayega within 10 minutes.',
      'Kisi ko mat batana aur call mat kaatna, abhi hum verification complete kar rahe hain.',
      'Aapko abhi SMS aaya hoga, jaldi karo — OTP 774210 batao warna paise transfer nahi honge.',
    ],
  },
  {
    id: 'tax-giftcard',
    title: 'IRS / Tax Warrant Gift Card',
    badge: 'ELDER SCAM',
    accent: 'coral',
    durationHint: '~11s',
    description: 'Threatens immediate arrest unless paid via prepaid Apple gift cards before midnight.',
    callerLabel: 'Claimed: IRS Federal Agent',
    expectedRisk: 'critical',
    turns: [
      'This is a final notice from the Internal Revenue Service regarding an unpaid tax warrant.',
      'Local police are on the way to your house within 30 minutes unless this case is settled immediately.',
      'To prevent arrest, go buy three Apple gift cards and keep this confidential — do not tell the store clerk or your family.',
      'Read me the card numbers and PIN 9012 right now while staying on the line.',
    ],
  },
  {
    id: 'grandparent-bail',
    title: 'Grandparent Emergency Bail',
    badge: 'EMOTIONAL BAIT',
    accent: 'indigo',
    durationHint: '~9s',
    description: 'Impersonates a panicked grandchild needing secret bail money sent right away.',
    callerLabel: 'Claimed: Unknown Relative',
    expectedRisk: 'high',
    turns: [
      'Grandma, it is me — I was in a car accident and my phone is broken so you will not recognize my voice.',
      'Please do not tell mom or dad yet, I am scared and I am in custody right now.',
      'They said I need bail money sent via Zelle or Western Union within 20 minutes or I go to jail tonight.',
    ],
  },
  {
    id: 'benign-clinic',
    title: 'Real Doctor Clinic Reminder',
    badge: 'SAFE CONTROL',
    accent: 'emerald',
    durationHint: '~8s',
    description: 'Normal appointment reminder with zero pressure — proves ScamShield stays calm with zero false alarms.',
    callerLabel: 'Claimed: City Dental Clinic',
    expectedRisk: 'low',
    turns: [
      'Hi, this is City Dental Clinic calling to confirm your appointment tomorrow at 10 AM.',
      'There is no rush. If you need to reschedule, you can hang up and call our official number listed on our card.',
      'Have a great afternoon and take your time.',
    ],
  },
];

export function getScenarioById(id) {
  return SCENARIOS.find((s) => s.id === id) || SCENARIOS[0];
}
