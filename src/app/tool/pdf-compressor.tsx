import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ChipGroup } from '../../components/ChipGroup';
import { useFeedback } from '../../components/Feedback';
import { FileNameInput } from '../../components/FileNameInput';
import { KeyboardScroll } from '../../components/KeyboardScroll';
import { PrimaryButton } from '../../components/PrimaryButton';
import { ToolHeader } from '../../components/ToolHeader';
import { colors, radius, shadow } from '../../constants/theme';
import { savePdfToFolder } from '../../services/imagesToPdf';
import {
  compressPdf,
  getPageCount,
  Level,
  LEVELS,
  Method,
  PdfCompressResult,
} from '../../services/pdfCompressor';
import { formatBytes, stripExtension } from '../../utils/format';

const ACCENT = '#EA580C';

type Status = 'idle' | 'working' | 'done';
type ModeType = 'quality' | 'target';
type TargetKey = '100' | '200' | '500' | '1024' | '2048' | 'custom';
type Picked = { uri: string; name: string; sizeBytes: number | null; pages: number | null };

const LEVEL_INFO: Record<Level, { label: string; hint: string }> = {
  light: { label: 'Light', hint: 'Best quality' },
  balanced: { label: 'Balanced', hint: 'Recommended' },
  strong: { label: 'Strong', hint: 'Much smaller' },
  extreme: { label: 'Extreme', hint: 'Smallest' },
};

const kbLabel = (kb: number) => (kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`);

export default function PdfCompressorScreen() {
  const { showToast, showDialog, confirm } = useFeedback();

  const [pdf, setPdf] = useState<Picked | null>(null);
  const [modeType, setModeType] = useState<ModeType>('quality');
  const [method, setMethod] = useState<Method>('smart');
  const [level, setLevel] = useState<Level>('balanced');
  const [targetKey, setTargetKey] = useState<TargetKey>('200');
  const [customKb, setCustomKb] = useState('300');
  const [fileName, setFileName] = useState('');
  const [status, setStatus] = useState<Status>('idle');
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<PdfCompressResult | null>(null);
  const [busy, setBusy] = useState<'save' | 'share' | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const working = status === 'working';
  const defaultName = pdf ? `${stripExtension(pdf.name)}_compressed` : '';
  const targetKb = targetKey === 'custom' ? parseInt(customKb, 10) : Number(targetKey);
  const targetValid = Number.isFinite(targetKb) && targetKb >= 20 && targetKb <= 51200;

  // ---------- actions ----------
  const pickPdf = async () => {
    const res = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
    if (res.canceled || !res.assets?.length) return;
    const a = res.assets[0];
    const name = a.name ?? 'document.pdf';

    setPdf({ uri: a.uri, name, sizeBytes: a.size ?? null, pages: null });
    setFileName(`${stripExtension(name)}_compressed`);
    setResult(null);
    setStatus('idle');

    try {
      const pages = await getPageCount(a.uri);
      setPdf((p) => (p && p.uri === a.uri ? { ...p, pages } : p));
    } catch (e) {
      setPdf(null);
      showDialog({
        variant: 'error',
        title: "Can't open this PDF",
        message: e instanceof Error ? e.message : 'The file may be damaged.',
      });
    }
  };

  const run = async (m: Method) => {
    if (!pdf) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setMethod(m);
    setStatus('working');
    setProgress(0);

    try {
      const out = await compressPdf(
        pdf.uri,
        modeType === 'quality' ? { method: m, level } : { method: m, targetBytes: targetKb * 1024 },
        fileName || defaultName,
        setProgress,
        controller.signal
      );
      setResult(out);
      setStatus('done');
      if (!out.reachedTarget && m === 'smart') {
        const yes = await confirm({
          title: `Couldn't reach ${kbLabel(targetKb)}`,
          message: 'Try scan compression? It makes the file much smaller, but the text will no longer be selectable.',
          confirmLabel: 'Try scan',
          cancelLabel: 'Keep this',
        });
        if (yes) run('scan');
      } else if (out.noGain) {
        showToast({ variant: 'info', message: 'This PDF is already well optimized' });
      } else if (!out.reachedTarget) {
        showToast({ variant: 'warning', message: `This is the smallest possible (${formatBytes(out.sizeBytes)})` });
      } else {
        showToast({ variant: 'success', message: 'PDF compressed' });
      }
    } catch (e) {
      setStatus('idle');
      if (!controller.signal.aborted) {
        showDialog({
          variant: 'error',
          title: "Couldn't compress",
          message: e instanceof Error ? e.message : 'Something went wrong. Please try again.',
        });
      }
    }
  };

  const handleCancel = async () => {
    const yes = await confirm({
      title: 'Stop compressing?',
      confirmLabel: 'Stop',
      cancelLabel: 'Keep going',
      destructive: true,
    });
    if (yes) abortRef.current?.abort();
  };

  const handleSave = async () => {
    if (!result) return;
    setBusy('save');
    try {
      const ok = await savePdfToFolder({ ...result, pages: pdf?.pages ?? 0 });
      if (ok) showToast({ variant: 'success', message: 'PDF saved to your folder' });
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

  const handleShare = async () => {
    if (!result) return;
    setBusy('share');
    try {
      await Sharing.shareAsync(result.uri, { mimeType: 'application/pdf', dialogTitle: 'Share PDF' });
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

  const handleStartOver = () => {
    setPdf(null);
    setResult(null);
    setStatus('idle');
    setFileName('');
  };

  // ---------- result numbers ----------
  const before = pdf?.sizeBytes ?? 0;
  const saved = result && before ? Math.round((1 - result.sizeBytes / before) * 100) : null;

  // ---------- UI ----------
  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <ToolHeader title="PDF Compressor" />

      <KeyboardScroll contentContainerStyle={styles.content}>
        {!pdf ? (
          <Pressable onPress={pickPdf} style={({ pressed }) => [styles.dropzone, pressed && { opacity: 0.8 }]}>
            <View style={styles.dropIcon}>
              <Ionicons name="document-attach-outline" size={30} color={ACCENT} />
            </View>
            <Text style={styles.dropTitle}>Choose a PDF</Text>
            <Text style={styles.dropHint}>Make it smaller for email, forms and uploads</Text>
            <View style={styles.browseButton}>
              <Text style={styles.browseText}>Browse files</Text>
            </View>
          </Pressable>
        ) : status === 'done' && result ? (
          /* ---------- Result ---------- */
          <>
            <View style={styles.summaryCard}>
              <Text style={styles.summaryLabel}>
                {result.noGain ? 'Already optimized' : saved !== null && saved > 0 ? 'You saved' : 'Done'}
              </Text>
              <Text style={styles.summaryBig}>
                {!result.noGain && saved !== null && saved > 0 ? `${saved}%` : formatBytes(result.sizeBytes)}
              </Text>
              <Text style={styles.summaryMeta}>
                {result.noGain
                  ? 'No smaller version could be made'
                  : before
                    ? `${formatBytes(before)}  →  ${formatBytes(result.sizeBytes)}`
                    : formatBytes(result.sizeBytes)}
              </Text>
            </View>

            {result.noGain && method === 'smart' && (
              <View style={styles.note}>
                <Ionicons name="information-circle-outline" size={18} color="#B45309" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.noteText}>
                    This PDF has few large images, so Smart compression can't shrink it. Scan compression can
                    make it much smaller, but the text won't be selectable.
                  </Text>
                  <Pressable onPress={() => run('scan')} hitSlop={8} style={{ marginTop: 8 }}>
                    <Text style={styles.linkText}>Try Scan compression</Text>
                  </Pressable>
                </View>
              </View>
            )}

            {saved !== null && saved <= 5 && (
              <View style={styles.note}>
                <Ionicons name="information-circle-outline" size={18} color="#B45309" />
                <Text style={styles.noteText}>
                  This PDF has few images, so it can't get much smaller. Try Scan compression for a bigger
                  reduction.
                </Text>
              </View>
            )}

            <View style={styles.fileCard}>
              <View style={styles.fileIcon}>
                <Ionicons name="document-text" size={22} color={ACCENT} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.fileName} numberOfLines={1}>
                  {result.name}
                </Text>
                <Text style={styles.fileMeta}>
                  {method === 'smart' ? 'Smart · text selectable' : 'Scan · pages as images'}
                </Text>
              </View>
            </View>

            <View style={styles.links}>
              <Pressable onPress={() => setStatus('idle')} hitSlop={8}>
                <Text style={styles.linkText}>Change settings</Text>
              </Pressable>
              <Text style={{ color: colors.muted }}>•</Text>
              <Pressable onPress={handleStartOver} hitSlop={8}>
                <Text style={styles.linkText}>New PDF</Text>
              </Pressable>
            </View>
          </>
        ) : (
          <>
            {/* ---------- File ---------- */}
            <View style={styles.fileCard}>
              <View style={styles.fileIcon}>
                <Ionicons name="document-text" size={22} color={ACCENT} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.fileName} numberOfLines={1}>
                  {pdf.name}
                </Text>
                <Text style={styles.fileMeta}>
                  {[
                    pdf.pages !== null ? `${pdf.pages} ${pdf.pages === 1 ? 'page' : 'pages'}` : 'Reading…',
                    pdf.sizeBytes ? formatBytes(pdf.sizeBytes) : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </View>
              {!working && (
                <Pressable onPress={pickPdf} style={styles.changeButton} hitSlop={6}>
                  <Text style={styles.changeText}>Change</Text>
                </Pressable>
              )}
            </View>

            {/* ---------- Method ---------- */}
            <Text style={styles.sectionLabel}>Method</Text>
            <View style={styles.methodRow}>
              {(['smart', 'scan'] as Method[]).map((m) => {
                const active = method === m;
                return (
                  <Pressable
                    key={m}
                    onPress={() => setMethod(m)}
                    disabled={working}
                    style={[styles.methodCard, active && styles.cardActive]}
                  >
                    <Ionicons
                      name={m === 'smart' ? 'sparkles-outline' : 'scan-outline'}
                      size={20}
                      color={active ? ACCENT : colors.muted}
                    />
                    <Text style={[styles.methodLabel, active && { color: ACCENT }]}>
                      {m === 'smart' ? 'Smart' : 'Scan'}
                    </Text>
                    <Text style={styles.methodHint}>
                      {m === 'smart' ? 'Keeps text selectable' : 'Smallest, pages as images'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* ---------- Compress by ---------- */}
            <Text style={styles.sectionLabel}>Compress by</Text>
            <View style={styles.segment}>
              {(['quality', 'target'] as ModeType[]).map((m) => {
                const active = modeType === m;
                return (
                  <Pressable
                    key={m}
                    onPress={() => setModeType(m)}
                    disabled={working}
                    style={[styles.segmentItem, active && styles.segmentActive]}
                  >
                    <Text style={[styles.segmentText, active && { color: colors.text }]}>
                      {m === 'quality' ? 'Level' : 'Target size'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {modeType === 'quality' ? (
              <View style={styles.levelGrid}>
                {LEVELS.map((l) => {
                  const active = level === l;
                  return (
                    <Pressable
                      key={l}
                      onPress={() => setLevel(l)}
                      disabled={working}
                      style={[styles.levelCard, active && styles.cardActive]}
                    >
                      <Text style={[styles.levelLabel, active && { color: ACCENT }]}>{LEVEL_INFO[l].label}</Text>
                      <Text style={styles.levelHint}>{LEVEL_INFO[l].hint}</Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : (
              <View style={[styles.optionsCard, { marginTop: 12 }]}>
                <ChipGroup<TargetKey>
                  label="Make the PDF smaller than"
                  value={targetKey}
                  onChange={setTargetKey}
                  disabled={working}
                  accent={ACCENT}
                  last={targetKey !== 'custom'}
                  options={[
                    { key: '100', label: '100 KB' },
                    { key: '200', label: '200 KB' },
                    { key: '500', label: '500 KB' },
                    { key: '1024', label: '1 MB' },
                    { key: '2048', label: '2 MB' },
                    { key: 'custom', label: 'Custom' },
                  ]}
                />
                {targetKey === 'custom' && (
                  <View style={{ paddingBottom: 14 }}>
                    <View style={[styles.kbRow, !targetValid && { borderColor: '#EF4444' }]}>
                      <TextInput
                        value={customKb}
                        onChangeText={(t) => setCustomKb(t.replace(/[^0-9]/g, ''))}
                        keyboardType="number-pad"
                        maxLength={5}
                        editable={!working}
                        style={styles.kbInput}
                        selectTextOnFocus
                      />
                      <Text style={styles.kbUnit}>KB</Text>
                    </View>
                    {!targetValid && <Text style={styles.errorText}>Enter 20 – 51200 KB</Text>}
                  </View>
                )}
              </View>
            )}

            <Text style={styles.sectionLabel}>Save as</Text>
            <FileNameInput
              value={fileName}
              onChangeText={setFileName}
              extension="pdf"
              defaultValue={defaultName}
              editable={!working}
              accent={ACCENT}
            />
          </>
        )}
      </KeyboardScroll>

      {/* ---------- Footer ---------- */}
      {pdf && (
        <View style={styles.footer}>
          {working ? (
            <View>
              <View style={styles.progressTop}>
                <Text style={styles.progressTitle}>Compressing… {Math.round(progress * 100)}%</Text>
                <Pressable onPress={handleCancel} hitSlop={8}>
                  <Text style={styles.cancelText}>Cancel</Text>
                </Pressable>
              </View>
              <View style={styles.track}>
                <View style={[styles.fill, { width: `${Math.round(progress * 100)}%` as const }]} />
              </View>
            </View>
          ) : status === 'done' ? (
            <View style={styles.footerRow}>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Share"
                  icon="share-social-outline"
                  variant="outline"
                  color={ACCENT}
                  loading={busy === 'share'}
                  disabled={busy !== null}
                  onPress={handleShare}
                />
              </View>
              <View style={{ flex: 1 }}>
                <PrimaryButton
                  label="Save"
                  icon="folder-open-outline"
                  color={ACCENT}
                  loading={busy === 'save'}
                  disabled={busy !== null}
                  onPress={handleSave}
                />
              </View>
            </View>
          ) : (
            <PrimaryButton
              label={modeType === 'target' && targetValid ? `Compress under ${kbLabel(targetKb)}` : 'Compress PDF'}
              icon="contract-outline"
              color={ACCENT}
              disabled={pdf.pages === null || (modeType === 'target' && !targetValid)}
              onPress={() => run(method)}
            />
          )}
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, paddingBottom: 32 },

  sectionLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginTop: 22,
    marginBottom: 10,
  },

  dropzone: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: ACCENT + '66',
    backgroundColor: ACCENT + '0D',
    borderRadius: radius.lg,
    paddingVertical: 36,
    alignItems: 'center',
  },
  dropIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: ACCENT + '1F',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  dropTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  dropHint: { fontSize: 13, color: colors.muted, marginTop: 4, textAlign: 'center', paddingHorizontal: 20 },
  browseButton: {
    marginTop: 16,
    borderWidth: 1.5,
    borderColor: ACCENT,
    borderRadius: 999,
    paddingHorizontal: 20,
    paddingVertical: 9,
  },
  browseText: { color: ACCENT, fontWeight: '700', fontSize: 14 },

  fileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    marginTop: 4,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    ...shadow,
  },
  fileIcon: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: ACCENT + '1A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fileName: { fontSize: 15, fontWeight: '700', color: colors.text },
  fileMeta: { fontSize: 13, color: colors.muted, marginTop: 2 },
  changeButton: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  changeText: { fontSize: 13, fontWeight: '700', color: colors.text },

  methodRow: { flexDirection: 'row', gap: 10 },
  methodCard: {
    flex: 1,
    padding: 14,
    gap: 4,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  cardActive: { borderColor: ACCENT, backgroundColor: ACCENT + '0F' },
  methodLabel: { fontSize: 15.5, fontWeight: '800', color: colors.text, marginTop: 4 },
  methodHint: { fontSize: 12, color: colors.muted },

  segment: { flexDirection: 'row', padding: 4, borderRadius: radius.md, backgroundColor: colors.border + '99' },
  segmentItem: { flex: 1, height: 42, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  segmentActive: { backgroundColor: colors.surface, ...shadow },
  segmentText: { fontSize: 14, fontWeight: '600', color: colors.muted },

  levelGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10, marginTop: 12 },
  levelCard: {
    width: '48.5%',
    padding: 14,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  levelLabel: { fontSize: 15.5, fontWeight: '800', color: colors.text },
  levelHint: { fontSize: 12.5, color: colors.muted, marginTop: 2 },

  optionsCard: { backgroundColor: colors.surface, borderRadius: radius.lg, paddingHorizontal: 16, ...shadow },
  kbRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 50,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  kbInput: { flex: 1, fontSize: 17, fontWeight: '700', color: colors.text },
  kbUnit: { fontSize: 14, fontWeight: '600', color: colors.muted },
  errorText: { fontSize: 12.5, color: '#DC2626', marginTop: 6 },

  summaryCard: { paddingVertical: 26, alignItems: 'center', backgroundColor: ACCENT, borderRadius: radius.lg },
  summaryLabel: { fontSize: 14, fontWeight: '600', color: '#FFEDD5' },
  summaryBig: { fontSize: 44, fontWeight: '800', color: '#fff', marginTop: 2, letterSpacing: -1 },
  summaryMeta: { fontSize: 14, color: '#FFEDD5', marginTop: 4 },

  note: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 14,
    padding: 12,
    borderRadius: radius.sm,
    backgroundColor: '#FFFBEB',
  },
  noteText: { flex: 1, fontSize: 13, color: '#92400E', lineHeight: 19 },

  links: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10, marginTop: 20 },
  linkText: { fontSize: 14, fontWeight: '700', color: ACCENT },

  footer: {
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 8,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  footerRow: { flexDirection: 'row', gap: 12 },
  progressTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  progressTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  cancelText: { color: '#DC2626', fontWeight: '700', fontSize: 14 },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.border, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 4, backgroundColor: ACCENT },
});
