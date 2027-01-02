import { ScrollView, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'

export type LegalPageKind = 'privacy' | 'terms'
type Section = { title: string; paragraphs: string[] }

const updatedAt = '15 October 2026'
const privacySections: Section[] = [
  { title: '1. Who operates MedRep Connect Pro', paragraphs: [
    'MedRep Connect Pro is a job-listing service operated by M Divakar Reddy in Bengaluru, Karnataka, India. This policy applies to the MedRep Pro Android app and the MedRep Connect Pro website.',
    'Privacy questions or requests: email akhildivakara@gmail.com or raise a ticket from Account → Support.',
  ] },
  { title: '2. Information we collect', paragraphs: [
    'Account information includes your name, email address, authentication details and, when you provide it, mobile number. Your candidate profile may include city, state, education, skills, experience, preferences, biography and an optional profile photo.',
    'If you upload a resume, it is kept in private storage. Job activity can include saved vacancies, application history, the selected communication channel and access-unlock timestamps. Support tickets and replies are retained so we can handle your request. Payment providers send us transaction references and status so we can verify a pass; we do not receive or store your full card number, bank password, UPI PIN or OTP.',
    'We also receive limited technical and security information needed to operate the app, such as authentication events, device/app diagnostics and service logs. Live location is optional: only after you choose Share and grant foreground location permission, the app sends your current coordinates while it is open. Administrators can view that current location while it is being shared. We store one latest point, not a location history, and stale shares are automatically deleted after 90 seconds without an update.'
  ] },
  { title: '3. How we use information', paragraphs: [
    'We use account and profile information to operate your account, show your saved jobs and applications, support your job search, prevent misuse, verify paid access and respond to support requests. We do not sell personal information.',
    'Your profile stays associated with your account. It is not published as a public profile or automatically sent to every employer. If you opt in to live location sharing, the current point is used only to show an online, sharing user in the MFA-protected administrator console. Location sharing is foreground-only and can be stopped in Account → Profile.'
  ] },
  { title: '4. Phone and email in job applications', paragraphs: [
    'When you choose WhatsApp, call or email for a vacancy, the app opens the corresponding app on your device. WhatsApp and email messages are prefilled for you to review; you choose whether to send them. A call opens your phone dialer. A completed email or WhatsApp application message may include the profile details shown in the composer and is sent directly to that vacancy’s hiring contact by your device.',
    'Hiring contact details are returned by our server only when your paid pass is active or that job has a server-authorized contact unlock. Your phone number and email are not included in public job shares.',
  ] },
  { title: '5. Advertising and AdMob', paragraphs: [
    'The Android app may show Google AdMob banner ads and optional rewarded videos. Rewarded videos are used to request contact access; access is granted only after Google’s server-side reward verification. The website does not show these mobile ads.',
    'The app requests non-personalized ads. Google AdMob may process advertising identifiers, ad interactions, diagnostics and approximate network location to serve and measure ads, subject to Google’s policies and consent requirements. See Google’s privacy information at policies.google.com/privacy and policies.google.com/technologies/partner-sites.',
  ] },
  { title: '6. Service providers and sharing', paragraphs: [
    'We use Supabase for authentication, database and private file storage; Google Play for Android pass purchases; Google AdMob for in-app ads; and Razorpay for website payments. These providers process information needed to provide their services under their own terms and privacy policies.',
    'When you apply, the message you choose to send goes to the recruiter for that vacancy. We may disclose information where required by law or to protect users, the service or its security.',
  ] },
  { title: '7. Security and retention', paragraphs: [
    'We use authenticated access controls, row-level database policies, private storage and encrypted network connections to protect information. No online service can guarantee absolute security; protect your password and device.',
    'Resumes are stored privately and are scheduled for automatic deletion 30 days after upload. Signed resume links are access-controlled and should only be shared with the intended recruiter. Application, support and payment records are retained as needed to provide the service, resolve disputes and meet legal or accounting requirements.',
  ] },
  { title: '8. Your choices and rights', paragraphs: [
    'You can review and update profile information in Account → Profile, remove saved jobs, and request account/data deletion from Support. You may also contact us to request access to, correction of or deletion of personal information, subject to records we must retain by law or for legitimate security and accounting purposes.',
    'You can manage Android advertising and consent choices in the app’s consent flow and your device settings. You can stop using the app at any time.',
  ] },
  { title: '9. Children and policy updates', paragraphs: [
    'The service is intended for adults aged 18 or over. We do not knowingly design it for children. If we learn that a child’s personal information was provided, contact us so we can review it.',
    'We may update this policy when the service or legal requirements change. The updated date above identifies the current version; material changes will be presented in the app or on our website.',
  ] },
  { title: '10. Contact', paragraphs: [
    'MedRep Connect Pro · M Divakar Reddy · Bengaluru, Karnataka, India. Email: akhildivakara@gmail.com. In-app: Account → Support.',
  ] },
]

const termsSections: Section[] = [
  { title: '1. The service', paragraphs: [
    'MedRep Connect Pro helps candidates discover vacancies and connect directly with recruiters. We are a listing and connection service, not the employer, a recruitment agency, or a party to an employment agreement. We do not promise interviews, responses, offers or employment.',
  ] },
  { title: '2. Eligibility and account responsibility', paragraphs: [
    'You must be at least 18 years old and legally able to work where the vacancy is located. Keep your sign-in credentials private and use only an account you control. You are responsible for activity performed through your account.',
    'Provide current, accurate information in your profile, resume, applications and any vacancy you post. Correct information that becomes outdated and do not impersonate another person or organization.',
  ] },
  { title: '3. Job listings and direct contact', paragraphs: [
    'Vacancies are supplied by employers, recruiters or users. We may review, change, suspend or remove listings, but cannot guarantee that every listing is complete, accurate, lawful, current or still open. Verify role, employer, location, salary and other terms directly before making a decision.',
    'Candidates and hiring contacts communicate directly through WhatsApp, the phone dialer or email on their own devices. MedRep Connect Pro does not negotiate employment terms, make hiring decisions or guarantee that a message is delivered or answered.',
  ] },
  { title: '4. Contact access and passes', paragraphs: [
    'Company names are public vacancy information. Hiring-person names, phone numbers and email addresses are private and are returned only when the server confirms an active paid pass or a current authorized contact unlock. A rewarded video unlock is granted only after server-side verification of completion. Do not copy, redistribute or misuse private contact information.',
    'Paid passes are one-time purchases for the duration and price shown in the app. Access begins after server verification and does not renew automatically unless a checkout explicitly says otherwise. Purchases and refunds are also subject to the applicable Google Play or Razorpay terms and law.',
  ] },
  { title: '5. Applying and your information', paragraphs: [
    'You are responsible for checking each prefilled WhatsApp or email message before sending it and for the information you choose to share. A phone call is initiated by your device. Do not send false, abusive, unlawful or unsolicited bulk messages.',
    'Application history records the selected job and communication channel. Resume links are private and access-controlled; do not forward a link to someone who should not access the file.',
  ] },
  { title: '6. User responsibilities and prohibited conduct', paragraphs: [
    'Do not post fabricated or misleading vacancies, collect contact details for spam, harass candidates or recruiters, scrape or resell listings, bypass access controls, access another user’s account or data, interfere with the app, or upload malicious or unlawful material.',
    'We may restrict or suspend access while investigating suspected abuse or a security risk. We will act subject to applicable law and may retain records needed to investigate or meet legal obligations.',
  ] },
  { title: '7. Privacy and advertising', paragraphs: [
    'Our Privacy Policy explains the information we process, how applications are shared and how AdMob advertising works. By using the service, you acknowledge that policy. Google AdMob may serve banner ads and optional rewarded videos in the Android app; the web app does not show these mobile ads.',
  ] },
  { title: '8. Payments, refunds and consumer rights', paragraphs: [
    'Google Play processes Android purchases and Razorpay processes website payments. We do not ask for your UPI PIN, bank PIN, password or OTP. Refund eligibility and processing depend on the purchase channel, provider rules and applicable consumer law; contact in-app Support with the order or payment reference.',
    'Nothing in these terms removes a right that cannot lawfully be excluded.',
  ] },
  { title: '9. Ownership, availability and disclaimers', paragraphs: [
    'The app, branding and service design belong to MedRep Connect Pro or its licensors. You receive a limited, personal, non-transferable permission to use the service for lawful job-search or hiring purposes. You retain rights in content you create, while allowing us to store and process it as needed to operate the service.',
    'The service is provided on an “as available” basis. We are not responsible for employer conduct, a recruiter’s decisions, a vacancy’s accuracy, or employment outcomes. To the extent permitted by law, we exclude indirect loss and limit liability to the amount recoverable under applicable law; mandatory statutory rights remain unaffected.',
  ] },
  { title: '10. Ending use and changes', paragraphs: [
    'You may stop using the service at any time and request account deletion through Account → Support. We may update these terms; the date above identifies the current version. Continued use after an update means you accept it to the extent permitted by law.',
    'These terms are governed by the laws of India. Courts in Bengaluru, Karnataka have jurisdiction, subject to mandatory consumer protections.',
  ] },
  { title: '11. Contact', paragraphs: [
    'MedRep Connect Pro · M Divakar Reddy · Bengaluru, Karnataka, India. Email: akhildivakara@gmail.com. For help, use Account → Support.',
  ] },
]

export default function LegalPage({ kind }: { kind: LegalPageKind }) {
  const isPrivacy = kind === 'privacy'
  const sections = isPrivacy ? privacySections : termsSections
  const title = isPrivacy ? 'Privacy Policy' : 'Terms & Conditions'
  return <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 28 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 18, backgroundColor: '#edf3ff', borderWidth: 1, borderColor: '#d9e4ff' }}>
      <View style={{ width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#ffffff' }}><Ionicons name={isPrivacy ? 'shield-checkmark-outline' : 'document-text-outline'} size={23} color="#1748dc" /></View>
      <View style={{ flex: 1, gap: 3 }}><Text style={{ color: '#172554', fontSize: 16, fontWeight: '900' }}>{title}</Text><Text style={{ color: '#64748b', fontSize: 11 }}>Last updated: {updatedAt}</Text></View>
    </View>
    <Text style={{ color: '#64748b', fontSize: 12, lineHeight: 18 }}>{isPrivacy ? 'How MedRep Connect Pro collects, uses, protects and shares information.' : 'Rules for using MedRep Connect Pro, posting vacancies and contacting recruiters.'}</Text>
    {sections.map((section) => <View key={section.title} style={{ gap: 8, padding: 14, borderRadius: 16, backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#e2e8f0' }}>
      <Text style={{ color: '#172554', fontSize: 13, fontWeight: '900' }}>{section.title}</Text>
      {section.paragraphs.map((paragraph) => <Text key={paragraph} style={{ color: '#475569', fontSize: 12, lineHeight: 19 }}>{paragraph}</Text>)}
    </View>)}
  </ScrollView>
}
