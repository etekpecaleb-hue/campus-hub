import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { OfficeConsole, type ConsoleSection } from '@/components/office/console';
import { Access, Announce, Integration, Overview, Security, Students, type IctcSection } from '@/components/office/ictc/sections';
import { dataRequests, milestones, verificationQueue } from '@/data/ictc';
import { useOnChange } from '@/hooks/use-on-change';
import { useOffice } from '@/store/office';
import { chapter } from '@/theme/chapter';

const KEYS: IctcSection[] = ['overview', 'announce', 'students', 'access', 'integration', 'security'];
const isSection = (s?: string): s is IctcSection => KEYS.includes(s as IctcSection);

/**
 * The ICTC portal: the university's IT centre runs Campus Hub's side of the integration. Platform
 * status and adoption, announcements with their reach, student verification, who can do what,
 * the integration plan, and data protection with an audit log. Figures are sample data until the
 * student records are connected, and the console says so in its top bar.
 */
export function IctcHome() {
  const params = useLocalSearchParams<{ s?: string }>();
  const [section, setSection] = useState<IctcSection>(isSection(params.s) ? params.s : 'overview');
  useOnChange(params.s, (s) => {
    if (isSection(s)) setSection(s);
  });
  const decisions = useOffice((s) => s.decisions);
  const done = useOffice((s) => s.requestsDone);
  const go = (s: IctcSection) => {
    setSection(s);
    router.setParams({ s });
  };

  const verify = verificationQueue.filter((v) => !decisions[v.id]).length;
  const requests = dataRequests.filter((r) => !done[r.id]).length;
  const sections: ConsoleSection<IctcSection>[] = [
    { key: 'overview', label: 'Overview', icon: ['speedometer', 'speedometer-outline'] },
    { key: 'announce', label: 'Announcements', icon: ['megaphone', 'megaphone-outline'] },
    { key: 'students', label: 'Students', icon: ['school', 'school-outline'], badge: verify || undefined },
    { key: 'access', label: 'Access', icon: ['key', 'key-outline'] },
    { key: 'integration', label: 'Integration', icon: ['git-network', 'git-network-outline'], badge: milestones.length },
    { key: 'security', label: 'Security & data', icon: ['shield-checkmark', 'shield-checkmark-outline'], badge: requests || undefined },
  ];

  return (
    <OfficeConsole
      portal="ictc"
      office="ICTC portal"
      sections={sections}
      section={section}
      go={go}
      note="Sample data until records are connected"
      person={{ name: 'ICTC administrator', role: `ICT Centre · ${chapter.short}`, initials: 'IC' }}>
      {section === 'overview' && <Overview go={go} />}
      {section === 'announce' && <Announce />}
      {section === 'students' && <Students />}
      {section === 'access' && <Access />}
      {section === 'integration' && <Integration />}
      {section === 'security' && <Security />}
    </OfficeConsole>
  );
}
