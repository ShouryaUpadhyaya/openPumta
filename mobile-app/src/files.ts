import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

/** Offer a file through Android's share sheet: save to Files or Drive, or send it somewhere */
export async function shareFile(name: string, mimeType: string, base64: string) {
  const file = new File(Paths.cache, name);
  file.create({ overwrite: true });
  file.write(base64, { encoding: 'base64' });
  await Sharing.shareAsync(file.uri, { mimeType, dialogTitle: name });
}
