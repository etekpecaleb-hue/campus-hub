import { Linking, View } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';

import { CampusMap } from '@/components/campus-map';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Sheet } from '@/components/ui/sheet';
import { Text } from '@/components/ui/text';
import { campus, placeById, routeBetween } from '@/data/campus';
import { useProfile } from '@/store/profile';

/**
 * Directions to a venue: the walking route from your hostel on the campus map when we know the spot,
 * and always a way to open it in Google Maps, which knows every building on campus.
 */
export function DirectionsSheet({ venue, placeId, onClose }: { venue: string; placeId?: string; onClose: () => void }) {
  const hostelId = useProfile((s) => s.hostelPlaceId);
  const progress = useSharedValue(0);
  const from = placeById(hostelId);
  const to = placeId ? placeById(placeId) : undefined;
  const openMaps = () => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${venue}, ${campus.name}, ${campus.city}`)}`);

  return (
    <Sheet title={`Directions to ${venue}`} onClose={onClose} footer={<Button title="Open in Google Maps" icon="navigate" variant="brand" full onPress={openMaps} />}>
      {to && to.id !== from.id ? (
        <View style={{ gap: 10 }}>
          <Card padded={false} style={{ overflow: 'hidden' }}>
            <CampusMap route={routeBetween(from.id, to.id)} from={from} to={to} progress={progress} marker="🚶🏾" showMarker={false} />
          </Card>
          <Text variant="small" color="textMuted">
            Walking route from {from.name} to {to.name}. Follow the highlighted path; Google Maps gives turn-by-turn directions.
          </Text>
        </View>
      ) : to ? (
        <Text color="textMuted">It’s right where you live — {to.name}. 🙌🏾</Text>
      ) : (
        <Text color="textMuted">
          {venue} isn’t on the campus map yet. Google Maps knows the way — or ask at the porters’ lodge.
        </Text>
      )}
    </Sheet>
  );
}
