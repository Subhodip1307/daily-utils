import { Ionicons } from '@expo/vector-icons';
import * as Sharing from 'expo-sharing';
import { useVideoPlayer, VideoView } from 'expo-video';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  FlatList,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFeedback } from '../../components/Feedback';
import { PrimaryButton } from '../../components/PrimaryButton';
import { ToolHeader } from '../../components/ToolHeader';
import { colors, radius, shadow } from '../../constants/theme';
import {
  copyToCache,
  hasAccess,
  listStatuses,
  requestAccess,
  saveStatus,
  StatusItem,
} from '../../services/statusSaver';

const ACCENT = '#16A34A';
const GAP = 8;

type MediaTab = 'image' | 'video';

export default function StatusSaverScreen() {
  const { width } = useWindowDimensions();
  const { showToast, showDialog } = useFeedback();

  const [granted, setGranted] = useState<boolean | null>(null);
  const [items, setItems] = useState<StatusItem[]>([]);
  const [tab, setTab] = useState<MediaTab>('image');
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<StatusItem | null>(null);
  const [busy, setBusy] = useState<'save' | 'share' | 'bulk' | null>(null);

  const tile = (width - 40 - GAP * 2) / 3;
  const visible = items.filter((i) => i.type === tab);
  const imageCount = items.filter((i) => i.type === 'image').length;
  const videoCount = items.length - imageCount;
  const selectMode = selected.size > 0;

  // ---------- loading ----------
  const load = async () => {
    setLoading(true);
    try {
      setItems(await listStatuses());
    } catch (e) {
      showDialog({
        variant: 'error',
        title: "Couldn't load statuses",
        message: e instanceof Error ? e.message : 'Something went wrong.',
      });
    } finally {
      setLoading(false);
    }
  };

  const check = () => {
    const ok = hasAccess();
    setGranted(ok);
    if (ok) load();
  };

  // check now, and again whenever the user comes back from Settings
  useEffect(() => {
    check();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- actions ----------
  const grantAccess = async () => {
    try {
      await requestAccess();
      check(); // for the popup on older Android
    } catch (e) {
      showDialog({
        variant: 'error',
        title: "Couldn't open settings",
        message: e instanceof Error ? e.message : 'Something went wrong.',
      });
    }
  };

  const toggleSelect = (item: StatusItem) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(item.path)) next.delete(item.path);
      else next.add(item.path);
      return next;
    });
  };

  const markSaved = (list: StatusItem[]) =>
    setSaved((prev) => {
      const next = new Set(prev);
      list.forEach((i) => next.add(i.path));
      return next;
    });

  const saveOne = async (item: StatusItem) => {
    setBusy('save');
    try {
      await saveStatus(item);
      markSaved([item]);
      showToast({ variant: 'success', message: 'Saved to your gallery' });
    } catch (e) {
      showDialog({
        variant: 'error',
        title: "Couldn't save",
        message: e instanceof Error ? e.message : 'Something went wrong.',
      });
    } finally {
      setBusy(null);
    }
  };

  const shareOne = async (item: StatusItem) => {
    setBusy('share');
    try {
      const file = await copyToCache(item);
      await Sharing.shareAsync(file, { dialogTitle: 'Share status' });
    } catch (e) {
      showDialog({
        variant: 'error',
        title: "Couldn't share",
        message: e instanceof Error ? e.message : 'Something went wrong.',
      });
    } finally {
      setBusy(null);
    }
  };

  const saveSelected = async () => {
    const list = items.filter((i) => selected.has(i.path));
    setBusy('bulk');
    try {
      for (const item of list) await saveStatus(item);
      markSaved(list);
      setSelected(new Set());
      showToast({
        variant: 'success',
        message: `Saved ${list.length} ${list.length === 1 ? 'status' : 'statuses'} to your gallery`,
      });
    } catch (e) {
      showDialog({
        variant: 'error',
        title: "Couldn't save",
        message: e instanceof Error ? e.message : 'Something went wrong.',
      });
    } finally {
      setBusy(null);
    }
  };

  // ---------- UI ----------
  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <ToolHeader title="Status Saver" />

      {/* Images / Videos tabs */}
      {granted && (
        <View style={styles.tabs}>
          {(['image', 'video'] as MediaTab[]).map((t) => {
            const active = tab === t;
            const count = t === 'image' ? imageCount : videoCount;
            return (
              <Pressable key={t} onPress={() => setTab(t)} style={[styles.tab, active && styles.tabActive]}>
                <Text style={[styles.tabText, active && { color: '#fff' }]}>
                  {t === 'image' ? 'Images' : 'Videos'} ({count})
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}

      {granted === null ? (
        <ActivityIndicator style={{ marginTop: 40 }} color={ACCENT} />
      ) : !granted ? (
        /* ---------- Permission ---------- */
        <View style={styles.permissionCard}>
          <View style={styles.permIcon}>
            <Ionicons name="logo-whatsapp" size={32} color={ACCENT} />
          </View>
          <Text style={styles.permTitle}>See your WhatsApp statuses</Text>
          <Text style={styles.permText}>Turn on the switch on the next screen, then come back.</Text>
          <View style={{ alignSelf: 'stretch', marginTop: 20 }}>
            <PrimaryButton label="Give access" icon="lock-open-outline" color={ACCENT} onPress={grantAccess} />
          </View>
        </View>
      ) : (
        /* ---------- Grid ---------- */
        <FlatList
          data={visible}
          key={tab}
          numColumns={3}
          keyExtractor={(i) => i.path}
          contentContainerStyle={styles.grid}
          columnWrapperStyle={{ gap: GAP }}
          ItemSeparatorComponent={() => <View style={{ height: GAP }} />}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={load} colors={[ACCENT]} />}
          renderItem={({ item }) => (
            <Tile
              item={item}
              size={tile}
              selected={selected.has(item.path)}
              saved={saved.has(item.path)}
              onPress={() => (selectMode ? toggleSelect(item) : setPreview(item))}
              onLongPress={() => toggleSelect(item)}
            />
          )}
          ListEmptyComponent={
            loading ? null : (
              <View style={styles.empty}>
                <Ionicons
                  name={tab === 'image' ? 'image-outline' : 'videocam-outline'}
                  size={44}
                  color={colors.border}
                />
                <Text style={styles.emptyTitle}>No {tab === 'image' ? 'images' : 'videos'} yet</Text>
                <Text style={styles.emptyText}>
                  Watch some statuses on WhatsApp, then pull down here to refresh.
                </Text>
              </View>
            )
          }
          ListFooterComponent={
            visible.length > 0 && !selectMode ? (
              <Text style={styles.footerHint}>Tap to preview · long-press to select many</Text>
            ) : null
          }
        />
      )}

      {/* ---------- Selection bar ---------- */}
      {selectMode && (
        <View style={styles.footer}>
          <View style={{ flex: 1 }}>
            <PrimaryButton
              label="Clear"
              variant="outline"
              color={ACCENT}
              disabled={busy !== null}
              onPress={() => setSelected(new Set())}
            />
          </View>
          <View style={{ flex: 1.4 }}>
            <PrimaryButton
              label={`Save ${selected.size}`}
              icon="download-outline"
              color={ACCENT}
              loading={busy === 'bulk'}
              onPress={saveSelected}
            />
          </View>
        </View>
      )}

      {/* ---------- Preview ---------- */}
      <Modal
        visible={!!preview}
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setPreview(null)}
      >
        {preview && (
          <SafeAreaView style={styles.previewSafe} edges={['top', 'bottom']}>
            <View style={styles.previewHeader}>
              <Pressable onPress={() => setPreview(null)} style={styles.closeButton} hitSlop={8}>
                <Ionicons name="close" size={24} color="#fff" />
              </Pressable>
            </View>

            <View style={{ flex: 1 }}>
              {preview.type === 'image' ? (
                <Image source={{ uri: preview.uri }} style={StyleSheet.absoluteFill} resizeMode="contain" />
              ) : (
                <VideoPreview uri={preview.uri} />
              )}
            </View>

            <View style={styles.previewFooter}>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Share"
                  icon="share-social-outline"
                  variant="outline"
                  color="#fff"
                  loading={busy === 'share'}
                  disabled={busy !== null}
                  onPress={() => shareOne(preview)}
                />
              </View>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label={saved.has(preview.path) ? 'Saved' : 'Save'}
                  icon={saved.has(preview.path) ? 'checkmark' : 'download-outline'}
                  color={ACCENT}
                  loading={busy === 'save'}
                  disabled={busy !== null}
                  onPress={() => saveOne(preview)}
                />
              </View>
            </View>
          </SafeAreaView>
        )}
      </Modal>
    </SafeAreaView>
  );
}

// ---------- small components ----------
function Tile({
  item,
  size,
  selected,
  saved,
  onPress,
  onLongPress,
}: {
  item: StatusItem;
  size: number;
  selected: boolean;
  saved: boolean;
  onPress: () => void;
  onLongPress: () => void;
}) {
  const [thumb, setThumb] = useState<string | null>(item.type === 'image' ? item.uri : null);

  useEffect(() => {
    if (item.type !== 'video') return;
    let alive = true;
    VideoThumbnails.getThumbnailAsync(item.uri, { time: 500, quality: 0.5 })
      .then((r) => alive && setThumb(r.uri))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [item]);

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={250}
      style={({ pressed }) => [
        styles.tile,
        { width: size, height: size * 1.35 },
        selected && styles.tileSelected,
        pressed && { opacity: 0.85 },
      ]}
    >
      {thumb ? (
        <Image source={{ uri: thumb }} style={StyleSheet.absoluteFill} resizeMode="cover" />
      ) : (
        <View style={styles.tilePlaceholder}>
          <Ionicons name="videocam" size={26} color={colors.muted} />
        </View>
      )}

      {item.type === 'video' && (
        <View style={styles.playBadge}>
          <Ionicons name="play" size={14} color="#fff" />
        </View>
      )}

      {saved && !selected && (
        <View style={styles.savedBadge}>
          <Ionicons name="checkmark" size={12} color="#fff" />
        </View>
      )}

      {selected && (
        <View style={styles.selectOverlay}>
          <Ionicons name="checkmark-circle" size={30} color="#fff" />
        </View>
      )}
    </Pressable>
  );
}

function VideoPreview({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.play();
  });
  return <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls />;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },

  tabs: { flexDirection: 'row', gap: 8, paddingHorizontal: 20, paddingTop: 8 },
  tab: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  tabActive: { backgroundColor: ACCENT, borderColor: ACCENT },
  tabText: { fontSize: 13.5, fontWeight: '700', color: colors.text },

  permissionCard: {
    margin: 20,
    padding: 24,
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    ...shadow,
  },
  permIcon: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: ACCENT + '1A',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  permTitle: { fontSize: 19, fontWeight: '800', color: colors.text },
  permText: { fontSize: 14, color: colors.muted, marginTop: 6, textAlign: 'center' },

  grid: { padding: 20, paddingBottom: 32 },
  tile: { borderRadius: 12, overflow: 'hidden', backgroundColor: colors.border },
  tileSelected: { borderWidth: 3, borderColor: ACCENT },
  tilePlaceholder: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  playBadge: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  savedBadge: {
    position: 'absolute',
    right: 6,
    top: 6,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: ACCENT,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#fff',
  },
  selectOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: ACCENT + '66',
    alignItems: 'center',
    justifyContent: 'center',
  },

  empty: { alignItems: 'center', marginTop: 50, paddingHorizontal: 30, gap: 8 },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  emptyText: { fontSize: 13.5, color: colors.muted, textAlign: 'center', lineHeight: 20 },
  footerHint: { textAlign: 'center', fontSize: 12.5, color: colors.muted, marginTop: 16 },

  footer: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 8,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },

  previewSafe: { flex: 1, backgroundColor: '#000' },
  previewHeader: { flexDirection: 'row', justifyContent: 'flex-end', padding: 12 },
  closeButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewFooter: { flexDirection: 'row', gap: 12, padding: 16 },
});