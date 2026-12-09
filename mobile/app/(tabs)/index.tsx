import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PictureCard } from '@/components/PictureCard';
import { fetchCards } from '@/services/api';
import type { PictureCard as PictureCardType } from '@/types/pictureCard';

export default function HomeScreen() {
  const router = useRouter();
  const [featuredCards, setFeaturedCards] = useState<PictureCardType[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadFeatured = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const cards = await fetchCards({ featured: true, limit: 12 });
      setFeaturedCards(cards);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load featured cards');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadFeatured();
  }, [loadFeatured]);

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadFeatured(true)}
            tintColor="#F5A623"
          />
        }
      >
        {/* Hero Banner */}
        <View style={styles.heroCard}>
          <Pressable
            style={styles.brandRow}
            onLongPress={() => router.push('/diagnostics')}
            delayLongPress={500}
          >
            <View style={styles.logoDot} />
            <Text style={styles.brandLabel}>PHOTON</Text>
          </Pressable>
          <Text style={styles.tagline}>Your Personal AI Photographer</Text>
          <Text style={styles.heroSubtitle}>
            Get real-time voice coaching behind the lens or break down any reference shot into pose, lighting, and camera steps.
          </Text>

          <View style={styles.quickActions}>
            <Pressable
              style={({ pressed }) => [styles.primaryBtn, pressed && styles.btnPressed]}
              onPress={() => router.push('/(tabs)/live')}
            >
              <Ionicons name="camera" size={20} color="#0B0C10" />
              <Text style={styles.primaryBtnText}>Live Camera</Text>
            </Pressable>

            <Pressable
              style={({ pressed }) => [styles.secondaryBtn, pressed && styles.btnPressed]}
              onPress={() => router.push('/(tabs)/recreate')}
            >
              <Ionicons name="sparkles" size={20} color="#F8FAFC" />
              <Text style={styles.secondaryBtnText}>Recreate</Text>
            </Pressable>
          </View>
        </View>

        {/* Featured Section */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Featured Picture Cards</Text>
          <Pressable onPress={() => router.push('/(tabs)/explore')}>
            <Text style={styles.seeAllText}>Explore all</Text>
          </Pressable>
        </View>

        {loading ? (
          <View style={styles.stateBox}>
            <ActivityIndicator color="#F5A623" size="large" />
          </View>
        ) : error ? (
          <View style={styles.stateBox}>
            <Text style={styles.errorText}>{error}</Text>
            <Pressable style={styles.retryBtn} onPress={() => loadFeatured()}>
              <Text style={styles.retryText}>Retry</Text>
            </Pressable>
          </View>
        ) : featuredCards.length === 0 ? (
          <View style={styles.stateBox}>
            <Text style={styles.emptyText}>No featured Picture Cards yet.</Text>
          </View>
        ) : (
          <FlatList
            data={featuredCards}
            keyExtractor={(item) => item.id}
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.carouselContent}
            renderItem={({ item }) => (
              <PictureCard
                card={item}
                compact
                onPress={() => router.push(`/card/${item.id}`)}
              />
            )}
          />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#0B0C10',
  },
  scroll: {
    flex: 1,
  },
  content: {
    paddingBottom: 32,
  },
  heroCard: {
    margin: 16,
    padding: 20,
    borderRadius: 22,
    backgroundColor: '#14161D',
    borderWidth: 1,
    borderColor: '#232634',
    gap: 12,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  logoDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#F5A623',
  },
  brandLabel: {
    color: '#F5A623',
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 2.4,
  },
  tagline: {
    color: '#F8FAFC',
    fontSize: 28,
    fontWeight: '800',
    lineHeight: 34,
  },
  heroSubtitle: {
    color: '#94A3B8',
    fontSize: 14,
    lineHeight: 20,
  },
  quickActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 6,
  },
  primaryBtn: {
    flex: 1,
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
  secondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#1C202B',
    borderWidth: 1,
    borderColor: '#2E3446',
    paddingVertical: 14,
    borderRadius: 14,
  },
  secondaryBtnText: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '700',
  },
  btnPressed: {
    opacity: 0.85,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    marginTop: 8,
    marginBottom: 12,
  },
  sectionTitle: {
    color: '#F8FAFC',
    fontSize: 18,
    fontWeight: '700',
  },
  seeAllText: {
    color: '#F5A623',
    fontSize: 14,
    fontWeight: '600',
  },
  carouselContent: {
    paddingHorizontal: 16,
  },
  stateBox: {
    marginHorizontal: 16,
    padding: 28,
    borderRadius: 16,
    backgroundColor: '#14161D',
    borderWidth: 1,
    borderColor: '#232634',
    alignItems: 'center',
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
  },
  retryBtn: {
    backgroundColor: '#1C202B',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 10,
  },
  retryText: {
    color: '#F5A623',
    fontWeight: '600',
  },
});
