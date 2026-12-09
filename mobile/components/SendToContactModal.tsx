import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as Contacts from 'expo-contacts';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  API_BASE_URL,
  discoverUsers,
  matchContacts,
  sendCardById,
} from '@/services/api';
import type { MatchedContact, PictureCard } from '@/types/pictureCard';

interface SendToContactModalProps {
  visible: boolean;
  card: PictureCard | null;
  onClose: () => void;
}

export function SendToContactModal({
  visible,
  card,
  onClose,
}: SendToContactModalProps) {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [photonUsers, setPhotonUsers] = useState<MatchedContact[]>([]);
  const [message, setMessage] = useState('');
  const [lookupQuery, setLookupQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [sendingToId, setSendingToId] = useState<string | null>(null);
  const [sentIds, setSentIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!visible || !card) return;
    let mounted = true;

    async function loadUsersAndContacts() {
      setLoading(true);
      setErrorMsg(null);

      try {
        const discoveredPromise = discoverUsers().catch(() => []);
        let matchedContacts: MatchedContact[] = [];

        if (Platform.OS !== 'web') {
          try {
            const { status } = await Contacts.requestPermissionsAsync();
            if (status === 'granted') {
              const { data } = await Contacts.getContactsAsync({
                fields: [Contacts.Fields.Emails, Contacts.Fields.PhoneNumbers],
              });

              const emailsSet = new Set<string>();
              const phonesSet = new Set<string>();
              for (const c of data) {
                for (const e of c.emails ?? []) {
                  if (e.email?.trim()) emailsSet.add(e.email.trim().toLowerCase());
                }
                for (const p of c.phoneNumbers ?? []) {
                  if (p.number?.trim()) phonesSet.add(p.number.trim());
                }
              }

              if (emailsSet.size > 0 || phonesSet.size > 0) {
                matchedContacts = await matchContacts(
                  Array.from(emailsSet),
                  Array.from(phonesSet),
                ).catch(() => []);
              }
            }
          } catch {
            // contacts optional
          }
        }

        const discovered = await discoveredPromise;
        const byId = new Map<string, MatchedContact>();
        for (const u of [...matchedContacts, ...discovered]) {
          if (u?.id && !byId.has(u.id)) {
            byId.set(u.id, u);
          }
        }

        if (mounted) {
          setPhotonUsers(Array.from(byId.values()));
        }
      } catch (err) {
        if (mounted) {
          setErrorMsg(
            err instanceof Error ? err.message : 'Unable to load PHOTON users.',
          );
        }
      } finally {
        if (mounted) setLoading(false);
      }
    }

    loadUsersAndContacts();
    return () => {
      mounted = false;
    };
  }, [visible, card]);

  async function handleSearchUser() {
    const raw = lookupQuery.trim();
    if (!raw || searching) return;

    setSearching(true);
    setErrorMsg(null);
    try {
      const isEmail = raw.includes('@');
      const matched = await matchContacts(
        isEmail ? [raw.toLowerCase()] : [],
        isEmail ? [] : [raw],
      );
      if (matched.length === 0) {
        setErrorMsg('No registered PHOTON user found for that email or phone.');
      } else {
        setPhotonUsers((prev) => {
          const map = new Map(prev.map((u) => [u.id, u]));
          for (const m of matched) {
            map.set(m.id, m);
          }
          return Array.from(map.values());
        });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Search failed.');
    } finally {
      setSearching(false);
    }
  }

  async function handleSendCard(recipient: MatchedContact) {
    if (!card || sendingToId) return;
    setSendingToId(recipient.id);
    try {
      await sendCardById(card.id, recipient.id, message.trim() || undefined);
      setSentIds((prev) => ({ ...prev, [recipient.id]: true }));
      if (Platform.OS !== 'web') {
        Alert.alert(
          'Sent!',
          `Sent "${card.title}" to ${recipient.full_name || recipient.email || 'your friend'}.`,
        );
      }
    } catch (err) {
      Alert.alert(
        'Send failed',
        err instanceof Error ? err.message : 'Could not send Picture Card.',
      );
    } finally {
      setSendingToId(null);
    }
  }

  const shareUrl = card ? `${API_BASE_URL}/cards/${card.id}` : '';
  const shareText = card
    ? `Try recreating "${card.title}" on PHOTON: ${shareUrl}`
    : '';

  async function handleCopyShareLink() {
    if (!shareUrl) return;
    try {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(shareUrl);
      } else {
        await Clipboard.setStringAsync(shareUrl);
      }
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      Alert.alert('Copy failed', 'Could not copy link to clipboard.');
    }
  }

  async function handleWhatsAppShare() {
    if (!shareText) return;
    const waUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;
    try {
      const canOpen = await Linking.canOpenURL(waUrl);
      if (canOpen) {
        await Linking.openURL(waUrl);
        return;
      }
    } catch {
      // fallback to system share
    }
    await handleSystemShare();
  }

  async function handleSystemShare() {
    if (!card) return;
    try {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({ title: card.title, text: shareText, url: shareUrl });
        return;
      }
      await Share.share({
        title: card.title,
        message: shareText,
        url: shareUrl,
      });
    } catch {
      // cancelled
    }
  }

  if (!card) return null;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.headerTextWrap}>
              <Text style={styles.title}>Share Picture Card</Text>
              <Text style={styles.subtitle} numberOfLines={1}>
                {card.title}
              </Text>
            </View>
            <Pressable onPress={onClose} hitSlop={10}>
              <Ionicons name="close" size={24} color="#F8FAFC" />
            </Pressable>
          </View>

          <ScrollView
            style={styles.listScroll}
            contentContainerStyle={styles.listContent}
            keyboardShouldPersistTaps="handled"
          >
            {/* Section 1: Send to PHOTON Users */}
            <Text style={styles.sectionTitle}>Send to PHOTON Users</Text>
            <TextInput
              style={styles.messageInput}
              value={message}
              onChangeText={setMessage}
              placeholder="Add an optional note..."
              placeholderTextColor="#64748B"
            />

            {loading ? (
              <View style={styles.centerBox}>
                <ActivityIndicator color="#F5A623" />
                <Text style={styles.hintText}>Loading PHOTON users...</Text>
              </View>
            ) : photonUsers.length === 0 ? (
              <Text style={styles.emptySectionText}>
                No other PHOTON profiles found yet—search by email/phone or use Quick Share below.
              </Text>
            ) : (
              photonUsers.map((friend) => {
                const isSent = Boolean(sentIds[friend.id]);
                const isSending = sendingToId === friend.id;
                return (
                  <View key={friend.id} style={styles.contactRow}>
                    <View style={styles.avatar}>
                      <Text style={styles.avatarText}>
                        {(friend.full_name || friend.email || 'P')
                          .charAt(0)
                          .toUpperCase()}
                      </Text>
                    </View>
                    <View style={styles.contactInfo}>
                      <Text style={styles.contactName} numberOfLines={1}>
                        {friend.full_name || friend.email || 'PHOTON User'}
                      </Text>
                      <Text style={styles.contactSub} numberOfLines={1}>
                        {friend.email || friend.phone || 'PHOTON Member'}
                      </Text>
                    </View>
                    <Pressable
                      style={[styles.sendBtn, isSent && styles.sentBtn]}
                      disabled={isSending || isSent}
                      onPress={() => handleSendCard(friend)}
                    >
                      {isSending ? (
                        <ActivityIndicator size="small" color="#0B0C10" />
                      ) : (
                        <Text
                          style={[
                            styles.sendBtnText,
                            isSent && styles.sentBtnText,
                          ]}
                        >
                          {isSent ? 'Sent!' : 'Send'}
                        </Text>
                      )}
                    </Pressable>
                  </View>
                );
              })
            )}

            {/* Section 2: Quick Share Actions */}
            <Text style={[styles.sectionTitle, styles.sectionGap]}>
              Quick Share Actions
            </Text>
            <View style={styles.quickShareRow}>
              <Pressable style={styles.quickBtn} onPress={handleCopyShareLink}>
                <Ionicons
                  name={copiedLink ? 'checkmark-circle' : 'copy-outline'}
                  size={17}
                  color={copiedLink ? '#22C55E' : '#38BDF8'}
                />
                <Text
                  style={[
                    styles.quickBtnText,
                    copiedLink && styles.copiedText,
                  ]}
                >
                  {copiedLink ? 'Copied!' : 'Copy Link'}
                </Text>
              </Pressable>

              <Pressable style={styles.quickBtn} onPress={handleWhatsAppShare}>
                <Ionicons name="logo-whatsapp" size={17} color="#22C55E" />
                <Text style={styles.quickBtnText}>WhatsApp</Text>
              </Pressable>

              <Pressable style={styles.quickBtn} onPress={handleSystemShare}>
                <Ionicons name="share-outline" size={17} color="#F5A623" />
                <Text style={styles.quickBtnText}>Share</Text>
              </Pressable>
            </View>

            {/* Section 3: Search by Email or Phone */}
            <Text style={[styles.sectionTitle, styles.sectionGap]}>
              Search by Email or Phone
            </Text>
            <View style={styles.searchRow}>
              <TextInput
                style={styles.searchInput}
                value={lookupQuery}
                onChangeText={setLookupQuery}
                placeholder="Friend's email or phone number..."
                placeholderTextColor="#64748B"
                autoCapitalize="none"
                onSubmitEditing={handleSearchUser}
              />
              <Pressable
                style={styles.searchBtn}
                onPress={handleSearchUser}
                disabled={searching}
              >
                {searching ? (
                  <ActivityIndicator size="small" color="#0B0C10" />
                ) : (
                  <Text style={styles.searchBtnText}>Find</Text>
                )}
              </Pressable>
            </View>

            {errorMsg ? <Text style={styles.errorText}>{errorMsg}</Text> : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#14161D',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: '#232634',
    maxHeight: '85%',
    padding: 18,
    gap: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  headerTextWrap: {
    flex: 1,
    gap: 2,
  },
  title: {
    color: '#F8FAFC',
    fontSize: 18,
    fontWeight: '800',
  },
  subtitle: {
    color: '#F5A623',
    fontSize: 13,
    fontWeight: '600',
  },
  listScroll: {
    maxHeight: 500,
  },
  listContent: {
    paddingBottom: 24,
    gap: 10,
  },
  sectionTitle: {
    color: '#38BDF8',
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  sectionGap: {
    marginTop: 8,
  },
  messageInput: {
    backgroundColor: '#0B0C10',
    borderWidth: 1,
    borderColor: '#232634',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#F8FAFC',
    fontSize: 13,
  },
  centerBox: {
    paddingVertical: 18,
    alignItems: 'center',
    gap: 8,
  },
  hintText: {
    color: '#94A3B8',
    fontSize: 12,
  },
  emptySectionText: {
    color: '#94A3B8',
    fontSize: 13,
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 14,
    backgroundColor: '#0B0C10',
    borderWidth: 1,
    borderColor: '#232634',
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#F5A623',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: '#0B0C10',
    fontWeight: '800',
    fontSize: 15,
  },
  contactInfo: {
    flex: 1,
    gap: 2,
  },
  contactName: {
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '700',
  },
  contactSub: {
    color: '#94A3B8',
    fontSize: 12,
  },
  sendBtn: {
    backgroundColor: '#F5A623',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  sentBtn: {
    backgroundColor: '#1C202B',
    borderWidth: 1,
    borderColor: '#22C55E',
  },
  sendBtnText: {
    color: '#0B0C10',
    fontSize: 12,
    fontWeight: '800',
  },
  sentBtnText: {
    color: '#22C55E',
  },
  quickShareRow: {
    flexDirection: 'row',
    gap: 8,
  },
  quickBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#0B0C10',
    borderWidth: 1,
    borderColor: '#232634',
    paddingVertical: 11,
    borderRadius: 12,
  },
  quickBtnText: {
    color: '#F8FAFC',
    fontSize: 12,
    fontWeight: '700',
  },
  copiedText: {
    color: '#22C55E',
  },
  searchRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  searchInput: {
    flex: 1,
    backgroundColor: '#0B0C10',
    borderWidth: 1,
    borderColor: '#232634',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#F8FAFC',
    fontSize: 13,
  },
  searchBtn: {
    backgroundColor: '#F5A623',
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 12,
  },
  searchBtnText: {
    color: '#0B0C10',
    fontSize: 13,
    fontWeight: '800',
  },
  errorText: {
    color: '#F87171',
    fontSize: 12,
  },
});
