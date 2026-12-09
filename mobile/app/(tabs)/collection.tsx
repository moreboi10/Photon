import { Ionicons } from '@expo/vector-icons';
import type { User } from '@supabase/supabase-js';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PictureCard } from '@/components/PictureCard';
import { SendToContactModal } from '@/components/SendToContactModal';
import { API_BASE_URL, fetchCollection, fetchReceivedCards } from '@/services/api';
import { setActiveReferenceCard } from '@/services/liveReferenceStore';
import { supabase } from '@/services/supabase';
import type { PictureCard as PictureCardType, SharedCardItem } from '@/types/pictureCard';

type CollectionTab = 'saved' | 'private' | 'published' | 'shared';

const COLLECTION_TABS: { key: CollectionTab; label: string }[] = [
  { key: 'saved', label: 'Saved' },
  { key: 'private', label: 'Private' },
  { key: 'published', label: 'Published' },
  { key: 'shared', label: 'Shared With Me' },
];

export default function CollectionScreen() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [activeTab, setActiveTab] = useState<CollectionTab>('saved');
  const [savedCards, setSavedCards] = useState<PictureCardType[]>([]);
  const [createdCards, setCreatedCards] = useState<PictureCardType[]>([]);
  const [sharedCards, setSharedCards] = useState<SharedCardItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sendTargetCard, setSendTargetCard] = useState<PictureCardType | null>(null);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      setUser(data.user ?? null);
    });
  }, []);

  const loadCollection = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const [data, received] = await Promise.all([
        fetchCollection(),
        fetchReceivedCards(),
      ]);
      setSavedCards(data.saved_cards ?? []);
      setCreatedCards(data.created_cards ?? []);
      setSharedCards(received.length > 0 ? received : (data.shared_cards ?? []));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load collection');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadCollection();
    }, [loadCollection]),
  );

  async function handleSignOut() {
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) {
      Alert.alert('Sign Out Failed', signOutError.message);
    }
  }

  const sharedByCardId = new Map<string, SharedCardItem>();
  for (const item of sharedCards) {
    sharedByCardId.set(item.card.id, item);
  }
  const visibleCards: PictureCardType[] =
    activeTab === 'saved'
      ? savedCards
      : activeTab === 'private'
        ? createdCards.filter((card) => card.visibility === 'private')
        : activeTab === 'published'
          ? createdCards.filter((card) => card.visibility === 'public')
          : sharedCards.map((item) => item.card);

  async function handleShare(card: PictureCardType) {
    try {
      await Share.share({
        title: card.title,
        message: `Check out "${card.title}" (${card.category}) on PHOTON: ${API_BASE_URL}/cards/${card.id}`,
      });
    } catch {
      // cancelled
    }
  }

  const displayName =
    (user?.user_metadata?.full_name as string | undefined) ||
    user?.email?.split('@')[0] ||
    'PHOTON Creator';
  const contactSubtitle =
    user?.email || (user?.user_metadata?.phone as string | undefined) || '';

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      {/* User Profile Header + Sign Out */}
      <View style={styles.profileHeader}>
        <View style={styles.avatarCircle}>
          <Text style={styles.avatarInitial}>
            {displayName.charAt(0).toUpperCase()}
          </Text>
        </View>
        <View style={styles.profileInfo}>
          <Text style={styles.profileName} numberOfLines={1}>
            {displayName}
          </Text>
          {contactSubtitle ? (
            <Text style={styles.profileEmail} numberOfLines={1}>
              {contactSubtitle}
            </Text>
          ) : null}
        </View>
        <Pressable
          style={({ pressed }) => [styles.signOutBtn, pressed && styles.pressed]}
          onPress={handleSignOut}
        >
          <Ionicons name="log-out-outline" size={16} color="#F87171" />
          <Text style={styles.signOutText}>Sign Out</Text>
        </Pressable>
      </View>

      <View style={styles.header}>
        <Text style={styles.title}>My Collection</Text>
        <Text style={styles.subtitle}>Saved references & your custom Picture Cards</Text>
      </View>

      <View style={styles.tabsRow}>
        {COLLECTION_TABS.map((tab) => {
          const active = tab.key === activeTab;
          return (
            <Pressable
              key={tab.key}
              onPress={() => setActiveTab(tab.key)}
              style={[styles.tabPill, active && styles.tabPillActive]}
            >
              <Text style={[styles.tabText, active && styles.tabTextActive]}>
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator color="#F5A623" size="large" />
        </View>
      ) : error ? (
        <View style={styles.centerBox}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable style={styles.retryBtn} onPress={() => loadCollection()}>
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={visibleCards}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => loadCollection(true)}
              tintColor="#F5A623"
            />
          }
          ListEmptyComponent={
            <View style={styles.centerBox}>
              <Ionicons name="albums-outline" size={36} color="#64748B" />
              <Text style={styles.emptyText}>
                {activeTab === 'saved'
                  ? 'No saved Picture Cards yet. Save one from Explore!'
                  : activeTab === 'private'
                    ? 'No private Picture Cards yet. Create one in Recreate.'
                    : activeTab === 'published'
                      ? 'No published Picture Cards yet.'
                      : 'No Picture Cards have been shared directly with you yet.'}
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const sharedMeta =
              activeTab === 'shared' ? sharedByCardId.get(item.id) : undefined;
            return (
              <View style={styles.cardWrapper}>
                {sharedMeta ? (
                  <View style={styles.sharedBadgeRow}>
                    <Ionicons name="person-circle-outline" size={16} color="#38BDF8" />
                    <Text style={styles.sharedFromText} numberOfLines={1}>
                      From {sharedMeta.sender_name || 'PHOTON Friend'}
                      {sharedMeta.message ? ` — "${sharedMeta.message}"` : ''}
                    </Text>
                  </View>
                ) : null}
                <PictureCard
                  card={item}
                  onPress={() => router.push(`/card/${item.id}`)}
                />
                <View style={styles.cardActions}>
                  <Pressable
                    style={({ pressed }) => [styles.actionBtnPrimary, pressed && styles.pressed]}
                    onPress={() => {
                      setActiveReferenceCard(item);
                      router.push({
                        pathname: '/(tabs)/live',
                        params: { cardId: item.id },
                      });
                    }}
                  >
                    <Ionicons name="camera" size={16} color="#0B0C10" />
                    <Text style={styles.actionBtnPrimaryText}>Open in Live Camera</Text>
                  </Pressable>

                  <Pressable
                    style={({ pressed }) => [styles.actionBtnSecondary, pressed && styles.pressed]}
                    onPress={() => setSendTargetCard(item)}
                  >
                    <Ionicons name="paper-plane-outline" size={16} color="#38BDF8" />
                    <Text style={styles.actionBtnSecondaryText}>Send</Text>
                  </Pressable>

                  <Pressable
                    style={({ pressed }) => [styles.actionBtnSecondary, pressed && styles.pressed]}
                    onPress={() => handleShare(item)}
                  >
                    <Ionicons name="share-outline" size={16} color="#F8FAFC" />
                  </Pressable>
                </View>
              </View>
            );
          }}
        />
      )}

      <SendToContactModal
        visible={sendTargetCard !== null}
        card={sendTargetCard}
        onClose={() => setSendTargetCard(null)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#0B0C10',
  },
  profileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 16,
    marginTop: 10,
    padding: 12,
    borderRadius: 16,
    backgroundColor: '#14161D',
    borderWidth: 1,
    borderColor: '#232634',
  },
  avatarCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#F5A623',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitial: {
    color: '#0B0C10',
    fontSize: 17,
    fontWeight: '800',
  },
  profileInfo: {
    flex: 1,
    gap: 2,
  },
  profileName: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '700',
  },
  profileEmail: {
    color: '#94A3B8',
    fontSize: 12,
  },
  signOutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(248, 113, 113, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.35)',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
  },
  signOutText: {
    color: '#F87171',
    fontSize: 12,
    fontWeight: '700',
  },
  header: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 10,
    gap: 4,
  },
  title: {
    color: '#F8FAFC',
    fontSize: 26,
    fontWeight: '800',
  },
  subtitle: {
    color: '#94A3B8',
    fontSize: 13,
  },
  tabsRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingBottom: 12,
    gap: 8,
  },
  tabPill: {
    flex: 1,
    paddingVertical: 9,
    paddingHorizontal: 6,
    borderRadius: 12,
    backgroundColor: '#14161D',
    borderWidth: 1,
    borderColor: '#232634',
    alignItems: 'center',
  },
  tabPillActive: {
    backgroundColor: '#F5A623',
    borderColor: '#F5A623',
  },
  tabText: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '700',
    textAlign: 'center',
  },
  tabTextActive: {
    color: '#0B0C10',
  },
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 32,
    gap: 16,
  },
  cardWrapper: {
    gap: 8,
  },
  sharedBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: 'rgba(56, 189, 248, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.3)',
  },
  sharedFromText: {
    flex: 1,
    color: '#BAE6FD',
    fontSize: 12,
    fontWeight: '600',
  },
  cardActions: {
    flexDirection: 'row',
    gap: 8,
  },
  actionBtnPrimary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#F5A623',
    paddingVertical: 11,
    borderRadius: 12,
  },
  actionBtnPrimaryText: {
    color: '#0B0C10',
    fontSize: 13,
    fontWeight: '700',
  },
  actionBtnSecondary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#14161D',
    borderWidth: 1,
    borderColor: '#232634',
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 12,
  },
  actionBtnSecondaryText: {
    color: '#F8FAFC',
    fontSize: 13,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.85,
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 12,
  },
  errorText: {
    color: '#F87171',
    fontSize: 14,
    textAlign: 'center',
  },
  emptyText: {
    color: '#94A3B8',
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  retryBtn: {
    backgroundColor: '#1C202B',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
  },
  retryText: {
    color: '#F5A623',
    fontWeight: '600',
  },
});
