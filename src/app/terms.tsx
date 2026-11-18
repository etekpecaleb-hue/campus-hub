import { CONTACT_EMAIL, LegalPage, LegalSection, P } from '@/components/web/legal-page';
import { MAX_FREE_DELIVERIES } from '@/lib/pricing';

export default function TermsScreen() {
  return (
    <LegalPage title="Terms of use" updated="18 November 2026">
      <LegalSection title="About these terms">
        <P>By using Campus Hub you agree to these terms. Campus Hub is made by CaChi Cloud (C3). The laws of the Federal Republic of Nigeria apply.</P>
      </LegalSection>

      <LegalSection title="Who can use Campus Hub">
        <P>
          Students we’ve confirmed through their school email, and the vendors and runners Campus Hub has approved. One account per person — keep your sign-in codes
          and PIN to yourself; Campus Hub staff will never ask for them.
        </P>
      </LegalSection>

      <LegalSection title="Orders and payments">
        <P bullet>Prices include the service fee shown at checkout, before you pay.</P>
        <P bullet>Each order comes from one store and travels in one sealed bag with one runner.</P>
        <P bullet>Payments are processed by Paystack. Hub Plus and Hub Max renew monthly or by semester until you cancel; cancelling stops the next renewal.</P>
        <P bullet>Hub Max includes up to {MAX_FREE_DELIVERIES} free deliveries a month.</P>
      </LegalSection>

      <LegalSection title="Deliveries and refunds">
        <P bullet>Scan the bag’s seal when it arrives. If the seal is broken, refuse the delivery — you get a full refund.</P>
        <P bullet>Campus Hub pays runners when you confirm the delivery; vendors never pay runners directly.</P>
        <P bullet>Food and drinks only go with runners who have reached Trusted or above.</P>
        <P bullet>For anything else that goes wrong with an order, use Get help on the order and we’ll sort it out with the store.</P>
      </LegalSection>

      <LegalSection title="Buying and selling between students">
        <P>
          You’re responsible for what you list and for describing it honestly. Pay inside Campus Hub — our protection doesn’t cover payments made outside the app. Meet
          somewhere busy. Don’t list anything illegal, stolen or dangerous, and never exam papers.
        </P>
      </LegalSection>

      <LegalSection title="What you post">
        <P>
          You own what you post and let Campus Hub show it in the app. No harassment, scams, threats, nudity, impersonation, false information or exam malpractice. We
          can remove content and suspend accounts that break these rules. If you see something that does, report it — reports are anonymous.
        </P>
      </LegalSection>

      <LegalSection title="The library">
        <P>
          Only upload notes and files you’re allowed to share. Your class rep or department checks uploads before they go live. If you believe something infringes your
          copyright, email {CONTACT_EMAIL} and we’ll take it down while we look into it.
        </P>
      </LegalSection>

      <LegalSection title="Our responsibility">
        <P>
          We work hard to keep Campus Hub running and safe, but it’s provided as it is. Stores are responsible for what they sell. As far as Nigerian law allows, our
          liability for an order is limited to what you paid for it.
        </P>
      </LegalSection>
    </LegalPage>
  );
}
