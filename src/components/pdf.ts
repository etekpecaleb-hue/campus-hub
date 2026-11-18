import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

/**
 * Turns an HTML page into a PDF. Phones get the share sheet (save to Files, send on WhatsApp);
 * the web opens the print dialog for just that page, where "Save as PDF" is one click.
 */
export async function savePdf(html: string, title: string) {
  if (Platform.OS === 'web') {
    printOnWeb(html);
    return;
  }
  const { uri } = await Print.printToFileAsync({ html });
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: title });
}

/** expo-print's web version prints the whole app, so the page goes into a hidden frame and prints from there. */
function printOnWeb(html: string) {
  const frame = document.createElement('iframe');
  Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
  document.body.appendChild(frame);
  const win = frame.contentWindow;
  if (!win) return frame.remove();
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  win.print();
  // print() blocks until the dialog closes in most browsers; clean up afterwards either way.
  setTimeout(() => frame.remove(), 1000);
}
