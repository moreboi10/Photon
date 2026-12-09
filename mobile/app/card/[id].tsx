import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { SendToContactModal } from '@/components/SendToContactModal';
import { API_BASE_URL, fetchCardById, saveCardToCollection } from '@/services/api';
import { setActiveReferenceCard } from '@/services/liveReferenceStore';
import type { PictureCard } from '@/types/pictureCard';

function formatLabel(key: string): string {
  return key
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function DetailSection({
  title,
  icon,
  data,
}: {
  title: string;
  icon: keyof typeof Ionicons.glyphMap;
  data?: Record<string, unknown>;
}) {
  const entries = Object.entries(data ?? {}).filter(
    ([, value]) => value !== null && value !== undefined && String(value).trim() !== '',
  );
  if (entries.length === 0) {
    return null;
  }

  return (
    <View style={styles.sectionCard}>
      <View style={styles.sectionHeader}>
        <Ionicons name={icon} size={18} color="#F5A623" />
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      <View style={styles.sectionBody}>
        {entries.map(([key, value]) => {
          const formatted = Array.isArray(value) ? value.join(' • ') : String(value);
          return (
            <View key={key} style={styles.detailRow}>
              <Text style={styles.detailKey}>{formatLabel(key)}</Text>
              <Text style={styles.detailValue}>{formatted}</Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

export default function CardDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [card, setCard] = useState<PictureCard | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [sendModalVisible, setSendModalVisible] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let mounted = true;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await fetchCardById(id);
        if (mounted) setCard(data);
      } catch (err) {
        if (mounted) {
          setError(err instanceof Error ? err.message : 'Unable to load Picture Card');
        }
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [id]);

  async function handleSave() {
    if (!card || saving) return;
    setSaving(true);
    try {
      await saveCardToCollection(card.id);
      setSaved(true);
      Alert.alert('Saved', `"${card.title}" has been added to My Collection.`);
    } catch (err) {
      Alert.alert(
        'Save failed',
        err instanceof Error ? err.message : 'Could not save this card.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleShare() {
    if (!card) return;
    try {
      await Share.share({
        title: card.title,
        message: `Check out "${card.title}" (${card.category}) on PHOTON: ${API_BASE_URL}/cards/${card.id}`,
      });
    } catch {
      // user cancelled share sheet
    }
  }

  if (loading) {
    return (
      <View style={styles.centerBox}>
        <ActivityIndicator color="#F5A623" size="large" />
      </View>
    );
  }

  if (error || !card) {
    return (
      <View style={styles.centerBox}>
        <Text style={styles.errorText}>{error ?? 'Picture Card not found'}</Text>
      </View>
    );
  }

  const instructionsList: string[] = Array.isArray(card.ai_instructions)
    ? card.ai_instructions
    : (card.ai_instructions?.coaching_cues ?? card.ai_instructions?.steps ?? []);

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Image
        source={{ uri: card.reference_image_path }}
        style={styles.heroImage}
        contentFit="cover"
      />

      <View style={styles.headerBlock}>
        <View style={styles.categoryPill}>
          <Text style={styles.categoryText}>{card.category}</Text>
        </View>
        <Text style={styles.title}>{card.title}</Text>
        {card.description ? (
          <Text style={styles.description}>{card.description}</Text>
        ) : null}
      </View>

      {/* 3 Action Buttons */}
      <View style={styles.actionsBlock}>
        <Pressable
          style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
          onPress={() => {
            setActiveReferenceCard(card);
            router.push({
              pathname: '/(tabs)/live',
              params: { cardId: card.id },
            });
          }}
        >
          <Ionicons name="camera" size={18} color="#0B0C10" />
          <Text style={styles.primaryBtnText}>Use in Live Camera</Text>
        </Pressable>

        <View style={styles.secondaryActionsRow}>
          <Pressable
            style={({ pressed }) => [
              styles.secondaryBtn,
              saved && styles.savedBtn,
              pressed && styles.pressed,
            ]}
            onPress={handleSave}
            disabled={saving}
          >
            <Ionicons
              name={saved ? 'bookmark' : 'bookmark-outline'}
              size={18}
              color={saved ? '#F5A623' : '#F8FAFC'}
            />
            <Text style={[styles.secondaryBtnText, saved && styles.savedBtnText]}>
              {saving ? 'Saving...' : saved ? 'Saved' : 'Save to Collection'}
            </Text>
          </Pressable>

          <Pressable
            style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}
            onPress={() => setSendModalVisible(true)}
          >
            <Ionicons name="paper-plane-outline" size={18} color="#38BDF8" />
            <Text style={styles.secondaryBtnText}>Send to Friend</Text>
          </Pressable>

          <Pressable
            style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}
            onPress={handleShare}
          >
            <Ionicons name="share-outline" size={18} color="#F8FAFC" />
            <Text style={styles.secondaryBtnText}>Share Link</Text>
          </Pressable>
        </View>
      </View>

      {instructionsList.length > 0 ? (
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeader}>
            <Ionicons name="list-outline" size={18} color="#38BDF8" />
            <Text style={styles.sectionTitle}>Step-by-Step Coaching</Text>
          </View>
          <View style={styles.sectionBody}>
            {instructionsList.map((step, index) => (
              <View key={`${index}-${step.slice(0, 12)}`} style={styles.stepRow}>
                <View style={styles.stepBadge}>
                  <Text style={styles.stepNumber}>{index + 1}</Text>
                </View>
                <Text style={styles.stepText}>{step}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      <DetailSection title="Pose" icon="body-outline" data={card.pose_details} />
      <DetailSection
        title="Camera Angle & Framing"
        icon="aperture-outline"
        data={card.camera_settings}
      />
      <DetailSection title="Lighting" icon="sunny-outline" data={card.lighting_details} />
      <DetailSection title="Style Notes" icon="color-palette-outline" data={card.style_details} />

      <SendToContactModal
        visible={sendModalVisible}
        card={card}
        onClose={() => setSendModalVisible(false)}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0B0C10',
  },
  content: {
    paddingBottom: 40,
  },
  centerBox: {
    flex: 1,
    backgroundColor: '#0B0C10',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  errorText: {
    color: '#F87171',
    fontSize: 15,
    textAlign: 'center',
  },
  heroImage: {
    width: '100%',
    height: 420,
    backgroundColor: '#14161D',
  },
  headerBlock: {
    padding: 16,
    gap: 8,
  },
  categoryPill: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(245, 166, 35, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(245, 166, 35, 0.4)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  categoryText: {
    color: '#F5A623',
    fontSize: 12,
    fontWeight: '700',
  },
  title: {
    color: '#F8FAFC',
    fontSize: 24,
    fontWeight: '800',
  },
  description: {
    color: '#94A3B8',
    fontSize: 14,
    lineHeight: 20,
  },
  actionsBlock: {
    paddingHorizontal: 16,
    marginBottom: 16,
    gap: 10,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#F5A623',
    paddingVertical: 14,
    borderRadius: 14,
  },
  primaryBtnText: {
    color: '#0B0C10',
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryActionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  secondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#14161D',
    borderWidth: 1,
    borderColor: '#232634',
    paddingVertical: 12,
    borderRadius: 14,
  },
  savedBtn: {
    borderColor: 'rgba(245, 166, 35, 0.5)',
  },
  secondaryBtnText: {
    color: '#F8FAFC',
    fontSize: 13,
    fontWeight: '600',
  },
  savedBtnText: {
    color: '#F5A623',
  },
  pressed: {
    opacity: 0.85,
  },
  sectionCard: {
    marginHorizontal: 16,
    marginBottom: 12,
    padding: 16,
    borderRadius: 16,
    backgroundColor: '#14161D',
    borderWidth: 1,
    borderColor: '#232634',
    gap: 12,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionTitle: {
    color: '#F8FAFC',
    fontSize: 16,
    fontWeight: '700',
  },
  sectionBody: {
    gap: 10,
  },
  detailRow: {
    gap: 2,
  },
  detailKey: {
    color: '#64748B',
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  detailValue: {
    color: '#E2E8F0',
    fontSize: 14,
    lineHeight: 20,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  stepBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(56, 189, 248, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  stepNumber: {
    color: '#38BDF8',
    fontSize: 12,
    fontWeight: '700',
  },
  stepText: {
    flex: 1,
    color: '#E2E8F0',
    fontSize: 14,
    lineHeight: 20,
  },
});
