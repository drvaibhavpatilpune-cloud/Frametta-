/**
 * T3.5A — Wall Photo Intake Foundation
 *
 * Scope: capture/pick wall photo, normalise HEIC → JPEG, persist URI
 * against the active project. NO compositing / placement / perspective
 * work here — those land in T3.5B.
 */
import React, { useCallback, useEffect, useState } from "react";
import {
  View, Text, StyleSheet, TouchableOpacity, Image, ActivityIndicator,
  Alert, Platform, Linking, ScrollView, SafeAreaView,
} from "react-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { exportBus } from "@/src/lib/exportBus";

const STORAGE_PREFIX = "framelab:wallImage:";
const MAX_DIM = 2400;          // downscale huge images for memory safety
const MIN_DIM = 320;           // sanity floor

const storageKey = (projectId: string | undefined) =>
  `${STORAGE_PREFIX}${projectId || "default"}`;

async function normaliseImage(uri: string): Promise<{ uri: string; width: number; height: number }> {
  // Always re-encode through expo-image-manipulator. This both converts
  // HEIC → JPEG (iOS) and caps the long edge to MAX_DIM so we don't
  // hold a 50MP image in memory through the rest of the pipeline.
  const result = await ImageManipulator.manipulateAsync(
    uri,
    [{ resize: { width: MAX_DIM } }],
    { compress: 0.92, format: ImageManipulator.SaveFormat.JPEG },
  );
  return { uri: result.uri, width: result.width, height: result.height };
}

function validate(width: number, height: number): string | null {
  if (width < MIN_DIM || height < MIN_DIM) {
    return `Photo is too small (${width}×${height}). Please use a larger image.`;
  }
  return null;
}

export default function WallUpload() {
  const router = useRouter();
  const params = useLocalSearchParams<{ projectId?: string; returnTo?: string }>();
  const projectId = (params.projectId as string) || undefined;
  const returnTo = (params.returnTo as string) || "/wall-canvas";

  // P0 BYPASS GUARD — /wall-upload only captures a wall photo. If the
  // user lands here without artwork already staged in exportBus,
  // they will end up at /wall-canvas with an empty "compose first"
  // empty state (or worse, accidentally re-use the same image as
  // both artwork and wall). Redirect them to the explicit 2-step
  // /wall-flow so they pick artwork first.
  useEffect(() => {
    const snap = exportBus.read();
    if (!snap?.photoUri) {
      router.replace("/wall-flow" as any);
    }
  }, [router]);

  const [wallUri, setWallUri] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // ── State restoration ─────────────────────────────────────────────
  useEffect(() => {
    (async () => {
      try {
        const stored = await AsyncStorage.getItem(storageKey(projectId));
        if (stored) setWallUri(stored);
      } catch (e) {
        // Non-fatal — fresh start
        console.warn("[wall-upload] restore failed:", e);
      }
    })();
  }, [projectId]);

  const persist = useCallback(async (uri: string) => {
    try {
      await AsyncStorage.setItem(storageKey(projectId), uri);
    } catch (e) {
      console.warn("[wall-upload] persist failed:", e);
    }
  }, [projectId]);

  // ── Permission recovery ───────────────────────────────────────────
  const openSettings = useCallback(() => {
    Linking.openSettings().catch(() => {});
  }, []);

  const onPermissionDenied = useCallback((kind: "camera" | "library") => {
    Alert.alert(
      `${kind === "camera" ? "Camera" : "Photo Library"} access needed`,
      `FrameLab needs ${kind} permission to ${kind === "camera" ? "capture your wall" : "import your wall photo"}. You can grant access in Settings.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Open Settings", onPress: openSettings },
      ],
    );
  }, [openSettings]);

  // ── Capture / pick ────────────────────────────────────────────────
  const fromCamera = useCallback(async () => {
    setError(null);
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      if (!perm.canAskAgain) onPermissionDenied("camera");
      else setError("Camera permission was not granted.");
      return;
    }
    setBusy(true);
    try {
      const r = await ImagePicker.launchCameraAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.95,
        exif: false,
      });
      if (r.canceled || !r.assets?.[0]) return;
      const a = r.assets[0];
      const v = validate(a.width || MIN_DIM, a.height || MIN_DIM);
      if (v) { setError(v); return; }
      const norm = await normaliseImage(a.uri);
      setWallUri(norm.uri);
      await persist(norm.uri);
    } catch (e: any) {
      setError(e?.message || "Could not capture photo. Please try again.");
    } finally {
      setBusy(false);
    }
  }, [persist, onPermissionDenied]);

  const fromLibrary = useCallback(async () => {
    setError(null);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      if (!perm.canAskAgain) onPermissionDenied("library");
      else setError("Photo library permission was not granted.");
      return;
    }
    setBusy(true);
    try {
      const r = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.95,
        exif: false,
        allowsMultipleSelection: false,
      });
      if (r.canceled || !r.assets?.[0]) return;
      const a = r.assets[0];
      const v = validate(a.width || MIN_DIM, a.height || MIN_DIM);
      if (v) { setError(v); return; }
      const norm = await normaliseImage(a.uri); // HEIC → JPEG happens here
      setWallUri(norm.uri);
      await persist(norm.uri);
    } catch (e: any) {
      setError(e?.message || "Could not load photo. Please try a different image.");
    } finally {
      setBusy(false);
    }
  }, [persist, onPermissionDenied]);

  const removePhoto = useCallback(async () => {
    setWallUri(null);
    try { await AsyncStorage.removeItem(storageKey(projectId)); } catch {}
  }, [projectId]);

  const onContinue = useCallback(() => {
    // Hand back to the caller. If the caller is the wall-canvas
    // (typical happy path), prefer replace so the back button on
    // the canvas returns straight to Export, not back through this
    // upload screen.
    if (returnTo === "/wall-canvas") {
      router.replace(returnTo as any);
    } else if (router.canGoBack()) {
      router.back();
    } else {
      router.replace(returnTo as any);
    }
  }, [router, returnTo]);

  return (
    <SafeAreaView style={s.safe}>
      <Stack.Screen options={{ title: "Your Wall", headerBackTitle: "Back" }} />
      <ScrollView contentContainerStyle={s.scroll}>
        <Text style={s.h1}>Add a photo of your wall</Text>
        <Text style={s.help}>
          We&apos;ll use this to preview your framed artwork in your actual space.
          Hold the camera level, frame the wall straight on, and include the
          full area where the artwork will hang.
        </Text>

        <View style={s.preview}>
          {wallUri ? (
            <Image source={{ uri: wallUri }} style={s.previewImg} resizeMode="cover" />
          ) : (
            <View style={s.placeholder}>
              <Text style={s.placeholderText}>No wall photo yet</Text>
            </View>
          )}
          {busy && (
            <View style={s.busy}>
              <ActivityIndicator size="large" color="#fff" />
            </View>
          )}
        </View>

        {error && <Text style={s.error}>{error}</Text>}

        <View style={s.actions}>
          <TouchableOpacity style={s.btn} onPress={fromCamera} disabled={busy}>
            <Text style={s.btnText}>{Platform.OS === "ios" ? "Take Photo" : "Use Camera"}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.btn} onPress={fromLibrary} disabled={busy}>
            <Text style={s.btnText}>Choose from Library</Text>
          </TouchableOpacity>
          {wallUri && (
            <TouchableOpacity style={s.btnGhost} onPress={removePhoto} disabled={busy}>
              <Text style={s.btnGhostText}>Remove Photo</Text>
            </TouchableOpacity>
          )}
        </View>

        <TouchableOpacity
          style={[s.btnPrimary, !wallUri && s.btnDisabled]}
          onPress={onContinue}
          disabled={!wallUri || busy}
        >
          <Text style={s.btnPrimaryText}>{wallUri ? "Continue" : "Add a photo to continue"}</Text>
        </TouchableOpacity>

        <Text style={s.foot}>
          Placement, scale, and perspective tools are coming next — this
          screen captures your wall so the framed preview is built from
          your actual room.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#F4EFE6" },
  scroll: { padding: 20, paddingBottom: 48 },
  h1: { fontSize: 22, fontWeight: "700", color: "#1A1A1A", marginBottom: 8 },
  help: { fontSize: 14, lineHeight: 20, color: "#5A554C", marginBottom: 16 },
  preview: {
    width: "100%", aspectRatio: 4 / 3, borderRadius: 12,
    backgroundColor: "#E6DFCF", overflow: "hidden", marginBottom: 12,
  },
  previewImg: { width: "100%", height: "100%" },
  placeholder: { flex: 1, alignItems: "center", justifyContent: "center" },
  placeholderText: { color: "#8A8275", fontSize: 14 },
  busy: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.35)", alignItems: "center", justifyContent: "center" },
  error: { color: "#9A2A2A", fontSize: 13, marginBottom: 10 },
  actions: { gap: 10, marginBottom: 20 },
  btn: {
    backgroundColor: "#1A1A1A", paddingVertical: 14, borderRadius: 10,
    alignItems: "center", minHeight: 48, justifyContent: "center",
  },
  btnText: { color: "#F4EFE6", fontSize: 15, fontWeight: "600" },
  btnGhost: {
    borderWidth: 1, borderColor: "#1A1A1A", paddingVertical: 14, borderRadius: 10,
    alignItems: "center", minHeight: 48, justifyContent: "center",
  },
  btnGhostText: { color: "#1A1A1A", fontSize: 15, fontWeight: "600" },
  btnPrimary: {
    backgroundColor: "#1A1A1A", paddingVertical: 16, borderRadius: 12,
    alignItems: "center", minHeight: 52, justifyContent: "center",
    marginTop: 8,
  },
  btnDisabled: { backgroundColor: "#9A9586" },
  btnPrimaryText: { color: "#F4EFE6", fontSize: 16, fontWeight: "700" },
  foot: { fontSize: 12, color: "#8A8275", marginTop: 16, lineHeight: 18 },
});
