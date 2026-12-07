import { Linking, View } from 'react-native';

import { CampusMapView } from '@/components/map/campus-map-view';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import { Sheet } from '@/components/ui/sheet';
import { Text } from '@/components/ui/text';
import { campus, confirmNote, placeById, toLatLng, type Place } from '@/data/campus';
import { walkLabel, walkRoute } from '@/lib/walk';
import { useProfile } from '@/store/profile';

/**
 * Directions to a venue: the walking route from your hostel along the campus paths when we know the
 * spot, and always a way to open it in Google Maps for turn-by-turn directions.
 */
export function DirectionsSheet({ venue, placeId, onClose }: { venue: string; placeId?: string; onClose: () => void }) {
  const hostelId = useProfile((s) => s.hostelPlaceId);
  const from = placeById(hostelId);
  const to = placeId ? placeById(placeId) : undefined;
  const walk = to && to.id !== from.id ? walkRoute(from.id, to.id) : undefined;
  const note = to && confirmNote(to);

  return (
    <Sheet title={`Directions to ${venue}`} onClose={onClose} footer={<Button title="Open in Google Maps" icon="navigate" variant="brand" full onPress={() => Linking.openURL(mapsUrl(venue, to))} />}>
      {to && walk ? (
        <View style={{ gap: 10 }}>
          <Card padded={false} style={{ overflow: 'hidden' }}>
            <CampusMapView route={walk} from={from} to={to} you={walk.points[0]} label={`Walking route from ${from.name} to ${to.name}, about ${walk.minutes} minutes`} />
          </Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Icon name="walk" size={18} color="primary" />
            <Text variant="bodyStrong">{walkLabel(walk)}</Text>
          </View>
          <Text variant="small" color="textMuted">
            From {from.name} to {to.name} along the campus paths. Google Maps gives turn-by-turn directions.
          </Text>
          {note && (
            <Text variant="small" color="textFaint">
              {to.name}: {note.toLowerCase()} on the campus map.
            </Text>
          )}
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

/** Walking directions to the spot when we're sure where it is; otherwise a search for the venue. */
function mapsUrl(venue: string, to?: Place) {
  if (to && to.confirm !== 'spot' && to.confirm !== 'both') {
    const { lat, lng } = toLatLng(to.door);
    return `https://www.google.com/maps/dir/?api=1&destination=${lat.toFixed(6)},${lng.toFixed(6)}&travelmode=walking`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${venue}, ${campus.name}, ${campus.city}`)}`;
}
