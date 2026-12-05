/**
 * Nigerian mobile numbers. Students type them every way: 0803…, 803…, +234 803…, 234803….
 * We keep the 10 national digits and check the network prefix (070/080/081/090/091 families).
 */
export function nationalDigits(input: string) {
  return input.replace(/\D/g, '').replace(/^234/, '').replace(/^0/, '');
}

export const isValidNgPhone = (input: string) => /^[789][01]\d{8}$/.test(nationalDigits(input));

/** "+2348031234567": the international form Supabase Auth and SMS providers expect. */
export const toE164 = (input: string) => `+234${nationalDigits(input)}`;

/** "+234 803 123 4567" */
export function formatNgPhone(input: string) {
  const d = nationalDigits(input);
  return `+234 ${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}`.trim();
}
