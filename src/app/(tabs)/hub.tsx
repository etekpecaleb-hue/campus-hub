import { Redirect } from 'expo-router';

/** Communities now live inside Chats (WhatsApp-style); keep /hub links working. */
export default function HubScreen() {
  return <Redirect href={{ pathname: '/chats', params: { tab: 'communities' } }} />;
}
