import { CONTACT_EMAIL, LegalPage, LegalSection, P } from '@/components/web/legal-page';

export default function PrivacyScreen() {
  return (
    <LegalPage title="Privacy" updated="18 November 2026">
      <LegalSection title="Who we are">
        <P>
          Campus Hub is made by CaChi Cloud (C3), a Nigerian software company. We handle your personal data in line with the Nigeria Data Protection Act 2023, and
          we never sell it.
        </P>
      </LegalSection>

      <LegalSection title="What we collect">
        <P bullet>Your account: your name, phone number, the school email we use to confirm you’re a student, your department, level, hostel and room, and a photo if you add one.</P>
        <P bullet>Orders and payments: what you order and from which store, your drop spot, and the seal you scan when it arrives. Card payments go through Paystack — we keep only the card type and its last four digits.</P>
        <P bullet>What you share: posts, comments, stories, chat messages, listings and the documents you upload to the library.</P>
        <P bullet>Safety records: reports you make or receive, the people you block, and delivery seal checks.</P>
        <P bullet>Your device: the app version and crash reports, so we can fix problems.</P>
      </LegalSection>

      <LegalSection title="How we use it">
        <P bullet>To run Campus Hub: deliver orders, pay vendors and runners, confirm you’re a student, and keep chats and tickets working offline.</P>
        <P bullet>To keep campus safe: check delivery seals, look into reports, and stop scams and exam malpractice.</P>
        <P bullet>To improve the app, and to show promoted posts and sponsored stores that suit your campus. We don’t sell your data or share it with advertisers.</P>
      </LegalSection>

      <LegalSection title="Who sees what">
        <P bullet>Vendors see your first name, your order and your drop spot.</P>
        <P bullet>Runners see your first name and drop spot, and reach you through a masked number — neither of you sees the other’s.</P>
        <P bullet>Other students see your name, photo, department, level and what you post. Your phone number and room stay private.</P>
        <P bullet>Your class rep or department sees documents you upload, so they can check them before they go live.</P>
        <P bullet>Companies that host our servers, send sign-in codes by SMS and process payments (Paystack) handle data only to provide those services.</P>
      </LegalSection>

      <LegalSection title="How long we keep it">
        <P>
          We keep your data while your account is open, and payment records for as long as Nigerian law requires. When you delete a message for everyone, it’s
          removed from the chat for everyone. When you close your account, we delete your profile and posts.
        </P>
      </LegalSection>

      <LegalSection title="Your rights">
        <P>
          You can ask to see, correct, download or delete your data, object to how we use it, or withdraw your consent. Email {CONTACT_EMAIL} or chat with Campus Hub
          Support in the app. You can also complain to the Nigeria Data Protection Commission.
        </P>
      </LegalSection>

      <LegalSection title="Changes">
        <P>If we change this policy, we’ll tell you in the app before the change applies.</P>
      </LegalSection>
    </LegalPage>
  );
}
