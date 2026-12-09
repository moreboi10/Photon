import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as MediaLibrary from 'expo-media-library';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { createCard } from '@/services/api';

interface CapturedPhotoModalProps {
  visible: boolean;
  imageUri: string | null;
  sourceType?: 'live' | 'recreate' | 'upload';
  defaultTitle?: string;
  defaultCategory?: string;
  onClose: () => void;
}

export function CapturedPhotoModal({
  visible,
  imageUri,
  sourceType = 'live',
  defaultTitle = 'Captured Shot',
  defaultCategory = 'Cinematic portraits',
  onClose,
}: CapturedPhotoModalProps) {
  const router = useRouter();
  const [savingGallery, setSavingGallery] = useState(false);
  const [savedGallery, setSavedGallery] = useState(false);
  const [savingCard, setSavingCard] = useState(false);
  const [savedCard, setSavedCard] = useState(false);

  if (!imageUri) {
    return null;
  }

  async function handleSaveToGallery() {
    if (!imageUri || savingGallery) return;
    setSavingGallery(true);
    try {
      if (Platform.OS === 'web') {
        const link = document.createElement('a');
        link.href = imageUri;
        link.download = `photon-${Date.now()}.jpg`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setSavedGallery(true);
        return;
      }

      const perm = await MediaLibrary.requestPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(
          'Permission required',
          'Please allow media library access to save photos to your gallery.',
        );
        return;
      }
      await MediaLibrary.saveToLibraryAsync(imageUri);
      setSavedGallery(true);
      Alert.alert('Saved to Gallery', 'Photo saved to your phone gallery.');
    } catch (err) {
      Alert.alert(
        'Save failed',
        err instanceof Error ? err.message : 'Unable to save photo to gallery.',
      );
    } finally {
      setSavingGallery(false);
    }
  }

  function handleSendToRecreate() {
    if (!imageUri) return;
    onClose();
    router.push({
      pathname: '/(tabs)/recreate',
      params: { imageUri },
    });
  }

  async function handleSavePrivateCard() {
    if (!imageUri || savingCard) return;
    setSavingCard(true);
    try {
      const created = await createCard({
        title: `${defaultTitle} (${new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        })})`,
        description: 'Saved directly from PHOTON capture.',
        source_type: sourceType,
        category: defaultCategory,
        reference_image_path: imageUri,
        pose_details: {
          stance: 'Relaxed natural posture',
        },
        lighting_details: {
          key_light: 'Soft natural light',
        },
        ai_instructions: {
          steps: ['Face toward the softest light source and keep a relaxed expression.'],
        },
        visibility: 'private',
        is_featured: false,
      });
      setSavedCard(true);
      if (Platform.OS === 'web') {
        onClose();
        router.push('/(tabs)/collection');
      } else {
        Alert.alert(
          'Saved Privately',
          `"${created.title}" added to My Collection.`,
          [
            {
              text: 'View Collection',
              onPress: () => {
                onClose();
                router.push('/(tabs)/collection');
              },
            },
            { text: 'OK', style: 'cancel' },
          ],
        );
      }
    } catch (err) {
      Alert.alert(
        'Save failed',
        err instanceof Error ? err.message : 'Could not save private Picture Card.',
      );
    } finally {
      setSavingCard(false);
    }
  }

  async function handleSendToContact() {
    if (!imageUri) return;
    try {
      await Share.share({
        title: defaultTitle,
        message: 'Shot with PHOTON — Your Personal AI Photographer',
        url: imageUri,
      });
    } catch {
      // user cancelled share sheet
    }
  }

  function handleDismiss() {
    setSavedGallery(false);
    setSavedCard(false);
    onClose();
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={handleDismiss}
    >
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>Captured Photo</Text>
            <Pressable onPress={handleDismiss} hitSlop={10}>
              <Ionicons name="close" size={24} color="#F8FAFC" />
            </Pressable>
          </View>

          <View style={styles.previewWrap}>
            <Image
              source={{ uri: imageUri }}
              style={styles.previewImage}
              contentFit="cover"
            />
          </View>

          <View style={styles.actionsList}>
            {/* 1. Save to Phone Gallery */}
            <Pressable
              style={({ pressed }) => [
                styles.actionBtn,
                styles.primaryAction,
                pressed && styles.pressed,
              ]}
              onPress={handleSaveToGallery}
              disabled={savingGallery}
            >
              {savingGallery ? (
                <ActivityIndicator color="#0B0C10" size="small" />
              ) : (
                <Ionicons
                  name={savedGallery ? 'checkmark-circle' : 'download-outline'}
                  size={20}
                  color="#0B0C10"
                />
              )}
              <Text style={styles.primaryActionText}>
                {savedGallery ? 'Saved to Phone Gallery' : 'Save to Phone Gallery'}
              </Text>
            </Pressable>

            {/* 2. Send to Recreate & Repose */}
            <Pressable
              style={({ pressed }) => [styles.actionBtn, pressed && styles.pressed]}
              onPress={handleSendToRecreate}
            >
              <Ionicons name="sparkles-outline" size={20} color="#38BDF8" />
              <Text style={styles.actionText}>Send to Recreate & Repose</Text>
            </Pressable>

            {/* 3. Save as Private Picture Card */}
            <Pressable
              style={({ pressed }) => [styles.actionBtn, pressed && styles.pressed]}
              onPress={handleSavePrivateCard}
              disabled={savingCard}
            >
              {savingCard ? (
                <ActivityIndicator color="#F5A623" size="small" />
              ) : (
                <Ionicons
                  name={savedCard ? 'checkmark-circle' : 'lock-closed-outline'}
                  size={20}
                  color="#F5A623"
                />
              )}
              <Text style={styles.actionText}>
                {savedCard ? 'Saved as Private Card' : 'Save as Private Picture Card'}
              </Text>
            </Pressable>

            {/* 4. Send to a Contact */}
            <Pressable
              style={({ pressed }) => [styles.actionBtn, pressed && styles.pressed]}
              onPress={handleSendToContact}
            >
              <Ionicons name="share-social-outline" size={20} color="#F8FAFC" />
              <Text style={styles.actionText}>Send to a Contact</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.78)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#14161D',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: '#232634',
    padding: 18,
    paddingBottom: 28,
    gap: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    color: '#F8FAFC',
    fontSize: 18,
    fontWeight: '800',
  },
  previewWrap: {
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#232634',
    backgroundColor: '#0B0C10',
  },
  previewImage: {
    width: '100%',
    height: 260,
  },
  actionsList: {
    gap: 10,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: '#1C202B',
    borderWidth: 1,
    borderColor: '#2E3446',
    paddingVertical: 13,
    borderRadius: 14,
  },
  primaryAction: {
    backgroundColor: '#F5A623',
    borderColor: '#F5A623',
  },
  primaryActionText: {
    color: '#0B0C10',
    fontSize: 14,
    fontWeight: '800',
  },
  actionText: {
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.85,
  },
});
