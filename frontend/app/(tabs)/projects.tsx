/**
 * Projects (Collections) tab — Sprint 2026-06-29 (P1)
 *
 * Dashboard for the user's saved Designer Pro workspaces. Pulls
 * from `/api/designer-projects` (scoped to `X-Device-Id`), renders
 * a 2-column grid with a thumbnail + meta footer, and exposes
 * Load / Delete CRUD actions. Tapping a project navigates back
 * into `template-canvas?projectId=…` which hydrates the workspace.
 *
 * Empty state coaches the user into starting their first project
 * via the Templates browser. Pull-to-refresh re-syncs the list.
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Image,
  RefreshControl,
  Alert,
  ActivityIndicator,
  Platform,
  useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useFocusEffect, Stack } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { api, type DesignerProject } from "@/src/lib/api";

const HOME = {
  bg: "#0A0A0A",
  surface: "#16181B",
  surfaceHi: "#1E2125",
  ink: "#F2F1EE",
  inkMuted: "#9AA0A6",
  inkSoft: "#C8CACF",
  borderHairline: "#2A2D32",
  gold: "#D6B475",
};

function formatRelative(iso: string | undefined | null): string {
  if (!iso) return "";
  try {
    const t = new Date(iso).getTime();
    const dt = Date.now() - t;
    const min = Math.floor(dt / 60000);
    if (min < 1) return "just now";
    if (min < 60) return `${min}m ago`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr}h ago`;
    const day = Math.floor(hr / 24);
    if (day < 7) return `${day}d ago`;
    return new Date(iso).toLocaleDateString();
  } catch {
    return "";
  }
}

export default function ProjectsScreen(): React.ReactElement {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const [projects, setProjects] = useState<DesignerProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // ── Grid sizing ──
  // 2-column on phones, 3-column on tablets/landscape.
  const numColumns = width >= 700 ? 3 : 2;
  const horizontalPadding = 16;
  const gutter = 12;
  const tileWidth = useMemo(
    () =>
      (width - horizontalPadding * 2 - gutter * (numColumns - 1)) /
      numColumns,
    [width, numColumns],
  );

  const fetchProjects = useCallback(async () => {
    try {
      const res = await api.listDesignerProjects();
      setProjects(res?.projects || []);
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn("[projects] fetch failed", e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Refresh whenever the tab gains focus — so a save from the
  // template canvas is visible immediately on the next visit.
  useFocusEffect(
    useCallback(() => {
      fetchProjects();
    }, [fetchProjects]),
  );

  // First-mount fetch in case useFocusEffect lags on web.
  useEffect(() => {
    fetchProjects();
  }, [fetchProjects]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    fetchProjects();
  }, [fetchProjects]);

  const handleLoad = useCallback(
    (proj: DesignerProject) => {
      Haptics.selectionAsync().catch(() => {});
      router.push({
        pathname: "/template-canvas",
        params: {
          projectId: proj.id,
          // Pass the template id so the canvas can fetch the
          // template before the project hydrate effect runs.
          templateId: proj.templateId || undefined,
        },
      });
    },
    [router],
  );

  const handleDelete = useCallback(
    (proj: DesignerProject) => {
      Alert.alert(
        "Delete project",
        `Remove "${proj.name}" from your collection? This cannot be undone.`,
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Delete",
            style: "destructive",
            onPress: async () => {
              setDeletingId(proj.id);
              Haptics.notificationAsync(
                Haptics.NotificationFeedbackType.Warning,
              ).catch(() => {});
              try {
                const ok = await api.deleteDesignerProject(proj.id);
                if (ok) {
                  setProjects((prev) => prev.filter((p) => p.id !== proj.id));
                }
              } catch (e) {
                // eslint-disable-next-line no-console
                console.warn("[projects] delete failed", e);
              } finally {
                setDeletingId(null);
              }
            },
          },
        ],
      );
    },
    [],
  );

  const renderTile = useCallback(
    ({ item }: { item: DesignerProject }) => {
      const thumbSrc =
        item.artworkThumbB64 ||
        item.wallThumbB64 ||
        item.artworkUri ||
        item.wallImageUri ||
        null;
      const isDeleting = deletingId === item.id;
      return (
        <View
          style={[
            styles.tile,
            { width: tileWidth },
          ]}
          testID={`project-tile-${item.id}`}
        >
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={`Load project ${item.name}`}
            onPress={() => handleLoad(item)}
            activeOpacity={0.85}
            style={styles.thumbWrap}
            testID={`project-tile-load-${item.id}`}
          >
            {thumbSrc ? (
              <Image
                source={{ uri: thumbSrc }}
                style={styles.thumb}
                resizeMode="cover"
              />
            ) : (
              <View style={[styles.thumb, styles.thumbEmpty]}>
                <Ionicons name="image-outline" size={26} color={HOME.inkMuted} />
                <Text style={styles.thumbEmptyTxt}>No preview</Text>
              </View>
            )}
            {/* Gold pill in the top-left if a frame style is set */}
            {item.frameStyle ? (
              <View style={styles.framePill}>
                <Ionicons name="layers" size={9} color={HOME.gold} />
                <Text style={styles.framePillTxt} numberOfLines={1}>
                  {item.frameStyle.replace(/-/g, " ")}
                </Text>
              </View>
            ) : null}
            {/* Mat swatch dot in the top-right */}
            {item.matHex ? (
              <View
                style={[
                  styles.matSwatch,
                  { backgroundColor: item.matHex },
                ]}
              />
            ) : null}
          </TouchableOpacity>

          <View style={styles.metaRow}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.tileName} numberOfLines={1}>
                {item.name}
              </Text>
              <Text style={styles.tileMeta} numberOfLines={1}>
                {formatRelative(item.updatedAt || item.createdAt)}
              </Text>
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={`Delete project ${item.name}`}
              onPress={() => handleDelete(item)}
              disabled={isDeleting}
              activeOpacity={0.7}
              hitSlop={8}
              style={styles.deleteBtn}
              testID={`project-tile-delete-${item.id}`}
            >
              {isDeleting ? (
                <ActivityIndicator size="small" color={HOME.inkMuted} />
              ) : (
                <Ionicons
                  name="trash-outline"
                  size={15}
                  color={HOME.inkMuted}
                />
              )}
            </TouchableOpacity>
          </View>
        </View>
      );
    },
    [deletingId, handleDelete, handleLoad, tileWidth],
  );

  const empty = !loading && projects.length === 0;

  return (
    <SafeAreaView style={styles.root} edges={["top"]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.header}>
        <View>
          <Text style={styles.headerTitle}>Projects</Text>
          <Text style={styles.headerSub}>
            {projects.length > 0
              ? `${projects.length} saved workspace${projects.length === 1 ? "" : "s"}`
              : "Save your first workspace from the studio"}
          </Text>
        </View>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Browse templates"
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            router.push("/templates");
          }}
          activeOpacity={0.85}
          style={styles.newBtn}
          testID="projects-new-btn"
        >
          <Ionicons name="add" size={16} color="#0E0F10" />
          <Text style={styles.newBtnTxt}>New</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.loadingBox}>
          <ActivityIndicator color={HOME.gold} />
        </View>
      ) : empty ? (
        <View style={styles.emptyBox}>
          <View style={styles.emptyIconWrap}>
            <Ionicons name="folder-open" size={32} color={HOME.gold} />
          </View>
          <Text style={styles.emptyTitle}>No projects yet</Text>
          <Text style={styles.emptyBody}>
            Open a template, dial in your frame and mat, then tap the{" "}
            <Text style={styles.emptyBodyAccent}>Save</Text> pill in the
            studio header to bookmark it here.
          </Text>
          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => router.push("/templates")}
            activeOpacity={0.9}
            style={styles.emptyCta}
            testID="projects-empty-cta"
          >
            <Ionicons name="grid-outline" size={16} color="#0E0F10" />
            <Text style={styles.emptyCtaTxt}>Browse templates</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={projects}
          keyExtractor={(p) => p.id}
          numColumns={numColumns}
          key={`grid-${numColumns}`} // force re-mount on column change
          renderItem={renderTile}
          contentContainerStyle={styles.gridContent}
          columnWrapperStyle={
            numColumns > 1 ? styles.gridRow : undefined
          }
          ItemSeparatorComponent={() => <View style={{ height: gutter }} />}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={HOME.gold}
            />
          }
          testID="projects-grid"
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: HOME.bg },
  header: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 18,
    gap: 12,
  },
  headerTitle: {
    color: HOME.ink,
    fontSize: 28,
    fontWeight: "700",
    letterSpacing: -0.3,
  },
  headerSub: {
    color: HOME.inkMuted,
    fontSize: 12,
    marginTop: 4,
    letterSpacing: 0.2,
  },
  newBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: HOME.gold,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
  },
  newBtnTxt: {
    color: "#0E0F10",
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
  loadingBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 36,
    gap: 12,
  },
  emptyIconWrap: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: "rgba(214,180,117,0.10)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(214,180,117,0.35)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  emptyTitle: {
    color: HOME.ink,
    fontSize: 18,
    fontWeight: "600",
    letterSpacing: 0.1,
  },
  emptyBody: {
    color: HOME.inkMuted,
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
    marginBottom: 12,
    maxWidth: 320,
  },
  emptyBodyAccent: {
    color: HOME.gold,
    fontWeight: "700",
  },
  emptyCta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: HOME.gold,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 999,
  },
  emptyCtaTxt: {
    color: "#0E0F10",
    fontSize: 14,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
  gridContent: {
    paddingHorizontal: 16,
    paddingBottom: 120,
  },
  gridRow: {
    gap: 12,
  },
  tile: {
    backgroundColor: HOME.surface,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: HOME.borderHairline,
    overflow: "hidden",
  },
  thumbWrap: {
    aspectRatio: 1,
    backgroundColor: HOME.surfaceHi,
    position: "relative",
  },
  thumb: {
    flex: 1,
    width: "100%",
  },
  thumbEmpty: {
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  thumbEmptyTxt: {
    color: HOME.inkMuted,
    fontSize: 11,
    letterSpacing: 0.4,
  },
  framePill: {
    position: "absolute",
    top: 8,
    left: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: "rgba(10,10,10,0.72)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(214,180,117,0.4)",
    maxWidth: "80%",
  },
  framePillTxt: {
    color: HOME.gold,
    fontSize: 9.5,
    fontWeight: "700",
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  matSwatch: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.55)",
    ...(Platform.OS === "web"
      ? { boxShadow: "0 2px 6px rgba(0,0,0,0.45)" }
      : { boxShadow: "0 2px 6px rgba(0,0,0,0.45)" }),
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  tileName: {
    color: HOME.ink,
    fontSize: 13,
    fontWeight: "600",
    letterSpacing: 0.1,
  },
  tileMeta: {
    color: HOME.inkMuted,
    fontSize: 10.5,
    marginTop: 2,
    letterSpacing: 0.2,
  },
  deleteBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: HOME.surfaceHi,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: HOME.borderHairline,
  },
});
