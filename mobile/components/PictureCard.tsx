import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { PictureCard as PictureCardType } from '@/types/pictureCard';

interface PictureCardProps {
  card: PictureCardType;
  onPress?: () => void;
  compact?: boolean;
}

export function PictureCard({ card, onPress, compact = false }: PictureCardProps) {
  const lightingSummary =
    card.lighting_details?.contrast_ratio ||
    card.lighting_details?.key_light ||
    'Balanced light';
  const poseSummary =
    card.pose_details?.framing ||
    card.pose_details?.stance ||
    'Natural pose';

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        compact ? styles.compactCard : styles.gridCard,
        pressed && styles.pressed,
      ]}
    >
      <View style={compact ? styles.compactImageWrap : styles.gridImageWrap}>
        <Image
          source={{ uri: card.reference_image_path }}
          style={styles.image}
          contentFit="cover"
          transition={200}
        />
        <View style={styles.categoryBadge}>
          <Text style={styles.categoryText} numberOfLines={1}>
            {card.category}
          </Text>
        </View>
      </View>

      <View style={styles.body}>
        <Text style={styles.title} numberOfLines={1}>
          {card.title}
        </Text>

        <View style={styles.tagsColumn}>
          <View style={styles.tagRow}>
            <Ionicons name="sunny-outline" size={12} color="#F5A623" />
            <Text style={styles.tagText} numberOfLines={1}>
              {String(lightingSummary)}
            </Text>
          </View>
          <View style={styles.tagRow}>
            <Ionicons name="body-outline" size={12} color="#38BDF8" />
            <Text style={styles.tagText} numberOfLines={1}>
              {String(poseSummary)}
            </Text>
          </View>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#14161D',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#232634',
    overflow: 'hidden',
  },
  compactCard: {
    width: 220,
    marginRight: 14,
  },
  gridCard: {
    flex: 1,
  },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.99 }],
  },
  compactImageWrap: {
    height: 240,
    width: '100%',
    backgroundColor: '#1C202B',
  },
  gridImageWrap: {
    height: 210,
    width: '100%',
    backgroundColor: '#1C202B',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  categoryBadge: {
    position: 'absolute',
    top: 10,
    left: 10,
    backgroundColor: 'rgba(11, 12, 16, 0.78)',
    borderWidth: 1,
    borderColor: 'rgba(245, 166, 35, 0.45)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    maxWidth: '85%',
  },
  categoryText: {
    color: '#F5A623',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  body: {
    padding: 12,
    gap: 8,
  },
  title: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '700',
  },
  tagsColumn: {
    gap: 4,
  },
  tagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  tagText: {
    color: '#94A3B8',
    fontSize: 12,
    flex: 1,
  },
});
