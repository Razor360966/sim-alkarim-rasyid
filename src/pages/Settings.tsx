import React, { useState, useEffect, useMemo } from "react";
import { useSchoolSettings } from "../hooks/schoolSettings.hook";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import { useSchoolIdentity } from "../contexts/SchoolIdentityContext";
import { schoolSettingsService, SettingsHistoryItem } from "../services/schoolSettings.service";
import { 
  Settings as SettingsIcon, 
  Clock, 
  Calendar, 
  Check, 
  Plus, 
  Trash2, 
  Save, 
  ShieldAlert, 
  Info,
  Sliders,
  Volume2,
  Coffee,
  Sparkles,
  ChevronRight,
  RefreshCw,
  AlertCircle,
  HelpCircle,
  Edit2,
  X,
  UserCheck,
  RotateCcw,
  Undo2,
  Eye,
  History,
  ArrowRight,
  CheckCircle2,
  School,
  Building,
  Globe,
  MapPin,
  Mail,
  Phone,
  User,
  Loader2,
  Printer,
  ArrowUp,
  ArrowDown,
  Copy,
  ListOrdered
} from "lucide-react";
import { generateDailySchedule, TimelineBlock, minutesToTime, timeToMinutes, getDefaultDailyStructures } from "../utils/scheduleCalculator";
import { SchoolSettings, BreakTime, RoutineActivity, DailyStructure, DailyActivity, DailyActivityType } from "../types";
import { TeachingAttendanceSettingsPanel } from "../components/TeachingAttendanceSettingsPanel";
import { ERaporPrintSettingsPanel } from "../components/ERaporPrintSettingsPanel";
import { ERaporSubjectOrderPanel } from "../components/ERaporSubjectOrderPanel";
import { isStrictRaporAdminRole } from "../utils/raporAccess";

const DAYS_OF_WEEK = ["Sabtu", "Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat"];

// Validate overlapping for break times
function checkBreakOverlap(breaks: BreakTime[]): string | null {
  for (let i = 0; i < breaks.length; i++) {
    for (let j = i + 1; j < breaks.length; j++) {
      const bA = breaks[i];
      const bB = breaks[j];
      const startA = timeToMinutes(bA.start);
      const endA = timeToMinutes(bA.end);
      const startB = timeToMinutes(bB.start);
      const endB = timeToMinutes(bB.end);
      
      if (startA < endB && startB < endA) {
        return `Tabrakan Istirahat: '${bA.name}' (${bA.start}-${bA.end}) dan '${bB.name}' (${bB.start}-${bB.end}) aktif pada jam yang tumpang tindih.`;
      }
    }
  }
  return null;
}

// Validate overlapping for routine activities on any active day
function checkRoutineOverlap(activities: RoutineActivity[], activeDays: string[]): string | null {
  const activeActivities = activities.filter(a => a.enabled);
  
  for (const day of activeDays) {
    const dailyActs = activeActivities.filter(a => {
      return a.days.some(d => 
        d.toLowerCase() === day.toLowerCase() || 
        d === "Semua Hari Aktif" || 
        d === "Semua"
      );
    });
    
    let finalActs = [...dailyActs];

    for (let i = 0; i < finalActs.length; i++) {
      for (let j = i + 1; j < finalActs.length; j++) {
        const actA = finalActs[i];
        const actB = finalActs[j];
        
        const startA = timeToMinutes(actA.startTime);
        const durationA = actA.duration || 10;
        const endA = startA + durationA;
        
        const startB = timeToMinutes(actB.startTime);
        const durationB = actB.duration || 10;
        const endB = startB + durationB;
        
        if (startA < endB && startB < endA) {
          return `Tabrakan Kegiatan Rutin (${day}): '${actA.name}' (${actA.startTime}-${minutesToTime(endA)}) dan '${actB.name}' (${actB.startTime}-${minutesToTime(endB)}) bertabrakan pada jam yang sama.`;
        }
      }
    }
  }
  return null;
}

// Helper to check overlap between activities within each daily structure
function checkDailyStructureOverlap(structures: DailyStructure[]): string | null {
  for (const ds of structures) {
    if (!ds.isActive) continue;
    const activeActs = (ds.activities || []).filter(a => a.isActive !== false);
    for (let i = 0; i < activeActs.length; i++) {
      for (let j = i + 1; j < activeActs.length; j++) {
        const actA = activeActs[i];
        const actB = activeActs[j];
        const startA = timeToMinutes(actA.startTime || "07:00");
        const durA = actA.durationMinutes || 10;
        const endA = actA.endTime ? timeToMinutes(actA.endTime) : startA + durA;

        const startB = timeToMinutes(actB.startTime || "07:00");
        const durB = actB.durationMinutes || 10;
        const endB = actB.endTime ? timeToMinutes(actB.endTime) : startB + durB;

        if (startA < endB && startB < endA) {
          return `Tabrakan Kegiatan (${ds.day}): '${actA.name}' (${actA.startTime}-${minutesToTime(endA)}) dan '${actB.name}' (${actB.startTime}-${minutesToTime(endB)}) bertabrakan pada jam yang sama.`;
        }
      }
    }
  }
  return null;
}

export default function Settings() {
  const { user, activeRole } = useAuth();
  const { toast } = useToast();
  const { identity, updateIdentity } = useSchoolIdentity();
  const { settings: fetchedSettings, isLoading, updateSettings, isUpdating, refetch } = useSchoolSettings();
  const isStrictAdmin = useMemo(() => isStrictRaporAdminRole(user, activeRole), [user, activeRole]);

  // Menu Tabs for sections
  const [activeTab, setActiveTab] = useState<
    "identitas-sekolah" | "hari-aktif" | "jam-sekolah" | "kegiatan-rutin" | "struktur-harian" | "waktu-istirahat" | "struktur-jp" | "absensi-mengajar" | "hari-libur" | "cetak-rapor" | "urutan-mapel" | "simpan" | "riwayat"
  >("identitas-sekolah");

  // School Identity form state
  const [identityForm, setIdentityForm] = useState(identity);
  const [isSavingIdentity, setIsSavingIdentity] = useState(false);

  useEffect(() => {
    if (identity) {
      setIdentityForm(identity);
    }
  }, [identity]);

  // Selected day for the timeline preview
  const [selectedPreviewDay, setSelectedPreviewDay] = useState("Senin");

  // Local state for school settings
  const [localSettings, setLocalSettings] = useState<SchoolSettings | null>(null);

  // Preview & Rollback states
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [historyItems, setHistoryItems] = useState<SettingsHistoryItem[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [isRollbacking, setIsRollbacking] = useState(false);

  // New break form state
  const [newBreakName, setNewBreakName] = useState("");
  const [newBreakStart, setNewBreakStart] = useState("09:20");
  const [newBreakEnd, setNewBreakEnd] = useState("09:40");
  const [newBreakDesc, setNewBreakDesc] = useState("");

  // Editing break state
  const [editingBreakId, setEditingBreakId] = useState<string | null>(null);
  const [editBreakName, setEditBreakName] = useState("");
  const [editBreakStart, setEditBreakStart] = useState("");
  const [editBreakEnd, setEditBreakEnd] = useState("");
  const [editBreakDesc, setEditBreakDesc] = useState("");

  // New routine activity form state
  const [newRoutineName, setNewRoutineName] = useState("");
  const [newRoutineEnabled, setNewRoutineEnabled] = useState(true);
  const [newRoutineDays, setNewRoutineDays] = useState<string[]>(["Senin"]);
  const [newRoutineStart, setNewRoutineStart] = useState("07:00");
  const [newRoutineDuration, setNewRoutineDuration] = useState<number>(15);
  const [newRoutineDesc, setNewRoutineDesc] = useState("");

  // Editing routine activity state
  const [editingRoutineId, setEditingRoutineId] = useState<string | null>(null);
  const [editRoutineName, setEditRoutineName] = useState("");
  const [editRoutineEnabled, setEditRoutineEnabled] = useState(true);
  const [editRoutineDays, setEditRoutineDays] = useState<string[]>([]);
  const [editRoutineStart, setEditRoutineStart] = useState("");
  const [editRoutineDuration, setEditRoutineDuration] = useState<number>(15);
  const [editRoutineDesc, setEditRoutineDesc] = useState("");

  // Dynamic Daily Structure state
  const [selectedStructureDay, setSelectedStructureDay] = useState("Senin");
  const [newActivityName, setNewActivityName] = useState("");
  const [newActivityType, setNewActivityType] = useState<DailyActivityType>("KEGIATAN_SEKOLAH");
  const [newActivityStart, setNewActivityStart] = useState("07:00");
  const [newActivityDuration, setNewActivityDuration] = useState<number>(30);
  const [showCopyModal, setShowCopyModal] = useState(false);
  const [copyTargetDays, setCopyTargetDays] = useState<string[]>([]);
  const [editingActivityId, setEditingActivityId] = useState<string | null>(null);
  const [editActivityName, setEditActivityName] = useState("");
  const [editActivityType, setEditActivityType] = useState<DailyActivityType>("KEGIATAN_SEKOLAH");
  const [editActivityStart, setEditActivityStart] = useState("");
  const [editActivityDuration, setEditActivityDuration] = useState<number>(30);

  // Custom loading state to handle timeout (max 3s)
  const [loadingTimedOut, setLoadingTimedOut] = useState(false);
  const [manualLoading, setManualLoading] = useState(true);

  // Sync fetched settings to local state
  useEffect(() => {
    if (fetchedSettings) {
      const cloned = JSON.parse(JSON.stringify(fetchedSettings));
      
      // Ensure local settings have schoolHours and lessonPeriod initialized
      if (!cloned.schoolHours) {
        cloned.schoolHours = {
          startTime: cloned.startTime || "07:00",
          endTime: cloned.endTime || "14:00"
        };
      }
      if (cloned.lessonPeriod === undefined) {
        cloned.lessonPeriod = cloned.jpDuration || 40;
      }

      // Ensure routineActivities has defaults
      if (!cloned.routineActivities) {
        cloned.routineActivities = [];
      }

      // Ensure dailyStructures has defaults
      if (!cloned.dailyStructures || cloned.dailyStructures.length === 0) {
        cloned.dailyStructures = getDefaultDailyStructures(cloned);
      }

      setLocalSettings(cloned);

      // Select first active day for preview
      if (cloned.activeDays && cloned.activeDays.length > 0) {
        setSelectedPreviewDay(cloned.activeDays[0]);
      }
    }
  }, [fetchedSettings]);

  // Handle max 3 seconds timeout for database loading
  useEffect(() => {
    let timer: NodeJS.Timeout;
    
    if (isLoading) {
      setManualLoading(true);
      setLoadingTimedOut(false);
      
      timer = setTimeout(() => {
        setLoadingTimedOut(true);
        setManualLoading(false);
      }, 3000);
    } else {
      setManualLoading(false);
      setLoadingTimedOut(false);
    }
    
    return () => {
      clearTimeout(timer);
    };
  }, [isLoading]);

  // Detect unsaved changes
  const hasUnsavedChanges = useMemo(() => {
    if (!fetchedSettings || !localSettings) return false;
    return JSON.stringify(fetchedSettings) !== JSON.stringify(localSettings);
  }, [fetchedSettings, localSettings]);

  // Dynamic Daily Structure helpers
  const currentDayStructure = useMemo(() => {
    if (!localSettings?.dailyStructures) return null;
    return localSettings.dailyStructures.find(
      ds => ds.day.toLowerCase() === selectedStructureDay.toLowerCase()
    ) || null;
  }, [localSettings?.dailyStructures, selectedStructureDay]);

  // Fetch settings history
  const fetchHistoryItems = async () => {
    setIsLoadingHistory(true);
    try {
      const items = await schoolSettingsService.getSettingsHistory();
      setHistoryItems(items);
    } catch (err) {
      console.error(err);
    } finally {
      setIsLoadingHistory(false);
    }
  };

  useEffect(() => {
    if (activeTab === "riwayat") {
      fetchHistoryItems();
    }
  }, [activeTab]);

  const userRole = (user?.role || "").toLowerCase();
  const userRoles = (user?.roles || []).map((r: string) => r.toLowerCase());

  const isAdmin = userRole === "admin" || userRole === "operator" || userRole === "tata usaha" || userRoles.includes("admin") || userRoles.includes("operator");
  const isKepalaSekolah = userRole === "kepala sekolah" || userRole === "pimpinan" || userRoles.includes("kepala sekolah") || userRoles.includes("pimpinan");
  const isWakakur = userRole === "wakil kepala sekolah" || userRole === "wakakur" || userRoles.includes("wakil kepala sekolah") || userRoles.includes("wakakur");
  const isGuruOnly = (userRole === "guru" || userRoles.includes("guru")) && !isAdmin && !isKepalaSekolah && !isWakakur;

  const canAccessTeachingSettings = (isAdmin || isKepalaSekolah || isWakakur) && !isGuruOnly;
  const canEditTeachingSettings = isAdmin || isKepalaSekolah;

  const hasWriteAccess = isAdmin || user?.role === "operator" || user?.role === "tata usaha";

  if (manualLoading) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 bg-slate-50 dark:bg-zinc-950 text-center min-h-[400px]">
        <RefreshCw className="h-8 w-8 animate-spin text-indigo-600 mb-2" />
        <p className="text-xs font-semibold text-slate-500 dark:text-zinc-400">Memuat konfigurasi sekolah...</p>
      </div>
    );
  }

  if (loadingTimedOut || !localSettings) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 bg-slate-50 dark:bg-zinc-950 text-center space-y-4 min-h-[400px]">
        <ShieldAlert className="h-12 w-12 text-rose-500" />
        <div>
          <p className="text-sm font-bold text-slate-800 dark:text-zinc-200">Gagal Memuat Pengaturan Sekolah (Waktu Habis)</p>
          <p className="text-xs text-slate-400 max-w-xs mx-auto mt-1">Gagal mengambil data dari database cloud Firestore dalam batas waktu 3 detik.</p>
        </div>
        <button
          onClick={() => {
            setLoadingTimedOut(false);
            setManualLoading(true);
            refetch();
          }}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl shadow-xs transition-colors"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Coba Lagi (Retry)
        </button>
      </div>
    );
  }

  // Handle toggle day checkbox
  const handleToggleActiveDay = (day: string) => {
    if (!hasWriteAccess) return;
    const currentDays = [...localSettings.activeDays];
    const index = currentDays.indexOf(day);
    if (index > -1) {
      if (currentDays.length === 1) return; // Prevent empty active days
      currentDays.splice(index, 1);
    } else {
      currentDays.push(day);
    }

    // Maintain Chronological view order based on DISPLAY requirement
    const orderedDays = DAYS_OF_WEEK.filter(d => currentDays.includes(d));

    setLocalSettings({
      ...localSettings,
      activeDays: orderedDays
    });
  };

  // Handle active days change (all selected or none)
  const handleToggleAllActiveDays = (isChecked: boolean) => {
    if (!hasWriteAccess) return;
    setLocalSettings({
      ...localSettings,
      activeDays: isChecked ? [...DAYS_OF_WEEK] : ["Senin"]
    });
  };

  // Add routine activity
  const handleAddRoutine = () => {
    if (!hasWriteAccess) return;
    if (!newRoutineName.trim()) {
      alert("Nama kegiatan rutin harus diisi!");
      return;
    }
    if (newRoutineDays.length === 0) {
      alert("Pilih minimal satu hari operasi!");
      return;
    }

    const startMins = timeToMinutes(newRoutineStart);
    const autoEndStr = minutesToTime(startMins + newRoutineDuration);

    const newItem: RoutineActivity = {
      id: `routine-${Date.now()}`,
      name: newRoutineName.trim(),
      enabled: newRoutineEnabled,
      days: [...newRoutineDays],
      startTime: newRoutineStart,
      duration: newRoutineDuration,
      autoEndTime: autoEndStr,
      priority: 3,
      description: newRoutineDesc.trim() || undefined
    };

    const updatedRoutines = [...(localSettings.routineActivities || []), newItem];

    // Real-time overlap check for this addition
    const testOverlap = checkRoutineOverlap(updatedRoutines, localSettings.activeDays);
    if (testOverlap) {
      alert(testOverlap);
      return;
    }

    setLocalSettings({
      ...localSettings,
      routineActivities: updatedRoutines
    });

    // Reset Form
    setNewRoutineName("");
    setNewRoutineDesc("");
    setNewRoutineStart("07:00");
    setNewRoutineDuration(15);
  };

  // Delete routine activity
  const handleDeleteRoutine = (id: string) => {
    if (!hasWriteAccess) return;

    setLocalSettings({
      ...localSettings,
      routineActivities: (localSettings.routineActivities || []).filter(r => r.id !== id)
    });
  };

  // Edit routine start
  const handleStartEditRoutine = (item: RoutineActivity) => {
    if (!hasWriteAccess) return;
    setEditingRoutineId(item.id);
    setEditRoutineName(item.name);
    setEditRoutineEnabled(item.enabled);
    setEditRoutineDays(item.days);
    setEditRoutineStart(item.startTime);
    setEditRoutineDuration(item.duration);
    setEditRoutineDesc(item.description || "");
  };

  // Save edited routine activity
  const handleSaveEditRoutine = () => {
    if (!hasWriteAccess || !editingRoutineId) return;
    if (!editRoutineName.trim()) {
      alert("Nama kegiatan rutin harus diisi!");
      return;
    }
    if (editRoutineDays.length === 0) {
      alert("Pilih minimal satu hari operasi!");
      return;
    }

    const startMins = timeToMinutes(editRoutineStart);
    const autoEndStr = minutesToTime(startMins + editRoutineDuration);

    const updatedRoutines = (localSettings.routineActivities || []).map(r => {
      if (r.id === editingRoutineId) {
        return {
          ...r,
          name: editRoutineName.trim(),
          enabled: editRoutineEnabled,
          days: [...editRoutineDays],
          startTime: editRoutineStart,
          duration: editRoutineDuration,
          autoEndTime: autoEndStr,
          description: editRoutineDesc.trim() || undefined
        };
      }
      return r;
    });

    // Check overlaps
    const testOverlap = checkRoutineOverlap(updatedRoutines, localSettings.activeDays);
    if (testOverlap) {
      alert(testOverlap);
      return;
    }

    setLocalSettings({
      ...localSettings,
      routineActivities: updatedRoutines
    });

    setEditingRoutineId(null);
  };

  // Add break time
  const handleAddBreak = () => {
    if (!hasWriteAccess) return;
    if (!newBreakName.trim()) {
      alert("Nama istirahat harus diisi!");
      return;
    }
    const startVal = timeToMinutes(newBreakStart);
    const endVal = timeToMinutes(newBreakEnd);
    if (startVal >= endVal) {
      alert("Jam Selesai harus setelah Jam Mulai!");
      return;
    }

    const calculatedDuration = endVal - startVal;

    const newBreak: BreakTime = {
      id: `break-${Date.now()}`,
      name: newBreakName.trim(),
      start: newBreakStart,
      end: newBreakEnd,
      duration: calculatedDuration
    };

    const updatedBreaks = [...(localSettings.breakTimes || []), newBreak];

    // Check overlap
    const testOverlap = checkBreakOverlap(updatedBreaks);
    if (testOverlap) {
      alert(testOverlap);
      return;
    }

    setLocalSettings({
      ...localSettings,
      breakTimes: updatedBreaks.sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start))
    });

    // Reset Form
    setNewBreakName("");
    setNewBreakDesc("");
  };

  // Delete break time
  const handleDeleteBreak = (id: string) => {
    if (!hasWriteAccess) return;
    setLocalSettings({
      ...localSettings,
      breakTimes: (localSettings.breakTimes || []).filter(b => b.id !== id)
    });
  };

  // Edit break start
  const handleStartEditBreak = (item: BreakTime) => {
    if (!hasWriteAccess) return;
    setEditingBreakId(item.id);
    setEditBreakName(item.name);
    setEditBreakStart(item.start);
    setEditBreakEnd(item.end);
  };

  // Save edited break time
  const handleSaveEditBreak = () => {
    if (!hasWriteAccess || !editingBreakId) return;
    if (!editBreakName.trim()) {
      alert("Nama istirahat harus diisi!");
      return;
    }
    const startVal = timeToMinutes(editBreakStart);
    const endVal = timeToMinutes(editBreakEnd);
    if (startVal >= endVal) {
      alert("Jam Selesai harus setelah Jam Mulai!");
      return;
    }

    const calculatedDuration = endVal - startVal;

    const updatedBreaks = (localSettings.breakTimes || []).map(b => {
      if (b.id === editingBreakId) {
        return {
          ...b,
          name: editBreakName.trim(),
          start: editBreakStart,
          end: editBreakEnd,
          duration: calculatedDuration
        };
      }
      return b;
    });

    // Check overlap
    const testOverlap = checkBreakOverlap(updatedBreaks);
    if (testOverlap) {
      alert(testOverlap);
      return;
    }

    setLocalSettings({
      ...localSettings,
      breakTimes: updatedBreaks.sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start))
    });

    setEditingBreakId(null);
  };

  // Toggle routine active check on table row directly
  const handleToggleRoutineActive = (index: number, isChecked: boolean) => {
    if (!hasWriteAccess || !localSettings.routineActivities) return;
    const updated = [...localSettings.routineActivities];
    updated[index] = {
      ...updated[index],
      enabled: isChecked
    };

    setLocalSettings({
      ...localSettings,
      routineActivities: updated
    });
  };

  // Dynamic Daily Structure handlers

  const handleToggleActivityActive = (activityId: string, isActive: boolean) => {
    if (!hasWriteAccess || !localSettings?.dailyStructures) return;
    const updated = localSettings.dailyStructures.map(ds => {
      if (ds.day.toLowerCase() === selectedStructureDay.toLowerCase()) {
        return {
          ...ds,
          activities: ds.activities.map(act => {
            if (act.id === activityId) {
              return { ...act, isActive };
            }
            return act;
          })
        };
      }
      return ds;
    });

    setLocalSettings({
      ...localSettings,
      dailyStructures: updated
    });
  };

  const handleStartEditActivity = (act: DailyActivity) => {
    setEditingActivityId(act.id);
    setEditActivityName(act.name);
    setEditActivityType(act.type);
    setEditActivityStart(act.startTime || "07:00");
    setEditActivityDuration(act.durationMinutes || 15);
  };

  const handleSaveEditActivity = () => {
    if (!hasWriteAccess || !localSettings?.dailyStructures || !editingActivityId) return;
    if (!editActivityName.trim()) {
      alert("Nama kegiatan tidak boleh kosong!");
      return;
    }

    const sMins = timeToMinutes(editActivityStart);
    const endStr = minutesToTime(sMins + editActivityDuration);

    const updated = localSettings.dailyStructures.map(ds => {
      if (ds.day.toLowerCase() === selectedStructureDay.toLowerCase()) {
        const activities = ds.activities.map(act => {
          if (act.id === editingActivityId) {
            return {
              ...act,
              name: editActivityName.trim(),
              type: editActivityType,
              startTime: editActivityStart,
              endTime: endStr,
              durationMinutes: editActivityDuration
            };
          }
          return act;
        }).sort((a, b) => timeToMinutes(a.startTime || "07:00") - timeToMinutes(b.startTime || "07:00"));

        return { ...ds, activities };
      }
      return ds;
    });

    setLocalSettings({
      ...localSettings,
      dailyStructures: updated
    });
    setEditingActivityId(null);
  };

  const handleDeleteActivity = (activityId: string) => {
    if (!hasWriteAccess || !localSettings?.dailyStructures) return;
    const updated = localSettings.dailyStructures.map(ds => {
      if (ds.day.toLowerCase() === selectedStructureDay.toLowerCase()) {
        return {
          ...ds,
          activities: ds.activities.filter(act => act.id !== activityId)
        };
      }
      return ds;
    });

    setLocalSettings({
      ...localSettings,
      dailyStructures: updated
    });
  };

  const handleMoveActivity = (index: number, direction: "up" | "down") => {
    if (!hasWriteAccess || !localSettings?.dailyStructures) return;
    const updated = localSettings.dailyStructures.map(ds => {
      if (ds.day.toLowerCase() === selectedStructureDay.toLowerCase()) {
        const list = [...ds.activities];
        const targetIdx = direction === "up" ? index - 1 : index + 1;
        if (targetIdx < 0 || targetIdx >= list.length) return ds;
        const temp = list[index];
        list[index] = list[targetIdx];
        list[targetIdx] = temp;
        list.forEach((a, i) => { a.order = i + 1; });
        return { ...ds, activities: list };
      }
      return ds;
    });

    setLocalSettings({
      ...localSettings,
      dailyStructures: updated
    });
  };

  const handleAddActivityToDay = () => {
    if (!hasWriteAccess || !localSettings) return;
    if (!newActivityName.trim()) {
      alert("Nama kegiatan harus diisi!");
      return;
    }

    const sMins = timeToMinutes(newActivityStart);
    const endStr = minutesToTime(sMins + newActivityDuration);

    const newAct: DailyActivity = {
      id: `act-${selectedStructureDay.toLowerCase()}-${Date.now()}`,
      name: newActivityName.trim(),
      type: newActivityType,
      isActive: true,
      startTime: newActivityStart,
      endTime: endStr,
      durationMinutes: newActivityDuration,
      order: (currentDayStructure?.activities?.length || 0) + 1
    };

    const currentStructures = localSettings.dailyStructures && localSettings.dailyStructures.length > 0
      ? localSettings.dailyStructures
      : getDefaultDailyStructures(localSettings);

    const updated = currentStructures.map(ds => {
      if (ds.day.toLowerCase() === selectedStructureDay.toLowerCase()) {
        const activities = [...(ds.activities || []), newAct].sort(
          (a, b) => timeToMinutes(a.startTime || "07:00") - timeToMinutes(b.startTime || "07:00")
        );
        return { ...ds, activities };
      }
      return ds;
    });

    setLocalSettings({
      ...localSettings,
      dailyStructures: updated
    });

    setNewActivityName("");
  };

  const handleCopyStructureToDays = (targetDays: string[]) => {
    if (!hasWriteAccess || !localSettings?.dailyStructures || !currentDayStructure) return;
    if (targetDays.length === 0) {
      alert("Pilih minimal satu hari tujuan!");
      return;
    }

    const updated = localSettings.dailyStructures.map(ds => {
      if (targetDays.includes(ds.day)) {
        const copiedActivities = currentDayStructure.activities.map((act, idx) => ({
          ...act,
          id: `act-${ds.day.toLowerCase()}-${Date.now()}-${idx}`
        }));
        return {
          ...ds,
          activities: copiedActivities
        };
      }
      return ds;
    });

    setLocalSettings({
      ...localSettings,
      dailyStructures: updated
    });
    setShowCopyModal(false);
    setCopyTargetDays([]);
    toast(`Struktur hari ${selectedStructureDay} berhasil disalin ke: ${targetDays.join(", ")}`, "success");
  };

  const handleResetDayStructure = (day: string) => {
    if (!hasWriteAccess || !localSettings) return;
    const defaultStructures = getDefaultDailyStructures(localSettings);
    const targetDefault = defaultStructures.find(ds => ds.day.toLowerCase() === day.toLowerCase());
    if (!targetDefault) return;

    const currentStructures = localSettings.dailyStructures && localSettings.dailyStructures.length > 0
      ? localSettings.dailyStructures
      : defaultStructures;

    const updated = currentStructures.map(ds => {
      if (ds.day.toLowerCase() === day.toLowerCase()) {
        return { ...targetDefault };
      }
      return ds;
    });

    setLocalSettings({
      ...localSettings,
      dailyStructures: updated
    });
    toast(`Struktur harian ${day} telah dikembalikan ke pengaturan standar`, "info");
  };

  // Check routine activity list overlaps
  const routineOverlapError = checkRoutineOverlap(localSettings?.routineActivities || [], localSettings?.activeDays || []);
  
  // Check daily structures overlaps
  const dailyStructureOverlapError = checkDailyStructureOverlap(localSettings?.dailyStructures || []);

  // Check break time list overlaps
  const breakOverlapError = checkBreakOverlap(localSettings?.breakTimes || []);

  // Final Overall Save Settings
  const handleSaveAllSettings = async () => {
    if (!hasWriteAccess || !localSettings) return;
    
    // Overall validations
    const startMins = timeToMinutes(localSettings.schoolHours?.startTime || "07:00");
    const endMins = timeToMinutes(localSettings.schoolHours?.endTime || "14:00");
    if (startMins >= endMins) {
      alert("Jam Masuk sekolah harus lebih awal dari Jam Pulang!");
      return;
    }

    if (dailyStructureOverlapError) {
      alert(dailyStructureOverlapError);
      return;
    }

    if (routineOverlapError) {
      alert(routineOverlapError);
      return;
    }

    if (breakOverlapError) {
      alert(breakOverlapError);
      return;
    }

    try {
      // Ensure dailyStructures exists
      const effectiveDailyStructures = localSettings.dailyStructures && localSettings.dailyStructures.length > 0
        ? localSettings.dailyStructures
        : getDefaultDailyStructures(localSettings);

      // Sync backward compatibility variables
      const payload: SchoolSettings = {
        ...localSettings,
        dailyStructures: effectiveDailyStructures,
        startTime: localSettings.schoolHours?.startTime || localSettings.startTime || "07:00",
        endTime: localSettings.schoolHours?.endTime || localSettings.endTime || "14:00",
        jpDuration: localSettings.lessonPeriod || localSettings.jpDuration || 40,
        lessonPeriod: localSettings.lessonPeriod || localSettings.jpDuration || 40,
        updatedBy: user?.uid || "system"
      };

      await updateSettings(payload, "Menyempurnakan konfigurasi School Settings lengkap.");
      setShowPreviewModal(false);
      fetchHistoryItems();
    } catch (e: any) {
      console.error(e);
      toast(e?.message || "Gagal menyimpan pengaturan sekolah", "error");
    }
  };

  // Reset local changes back to saved settings
  const handleResetLocalSettings = () => {
    if (fetchedSettings) {
      setLocalSettings(JSON.parse(JSON.stringify(fetchedSettings)));
    }
  };

  // Rollback to a historical version
  const handleRollbackVersion = async (item: SettingsHistoryItem) => {
    if (!hasWriteAccess) return;
    const confirmMsg = `Apakah Anda yakin ingin melakukan rollback (pemulihan) ke versi tanggal ${new Date(item.savedAt).toLocaleString('id-ID')}?\n\nPengaturan saat ini akan digantikan dengan versi ini.`;
    if (!window.confirm(confirmMsg)) return;

    setIsRollbacking(true);
    try {
      await schoolSettingsService.rollbackSettings(item, user?.uid || "system", user?.displayName || user?.email || "Admin");
      refetch();
      await fetchHistoryItems();
    } catch (err) {
      console.error(err);
      alert("Gagal melakukan rollback pengaturan.");
    } finally {
      setIsRollbacking(false);
    }
  };

  // Recalculate daily preview timeline based on the selected preview day
  const previewTimeline = generateDailySchedule(localSettings, selectedPreviewDay);
  const savedPreviewTimeline = generateDailySchedule(fetchedSettings || localSettings, selectedPreviewDay);

  // Helper styles for Timeline items
  const getTimelineItemStyle = (type: string) => {
    switch (type) {
      case "assembly":
        return "border-l-4 border-amber-500 bg-amber-50/50 dark:bg-amber-950/10 text-amber-900 dark:text-amber-300";
      case "special":
        return "border-l-4 border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/10 text-indigo-900 dark:text-indigo-300";
      case "jp":
        return "border-l-4 border-blue-500 bg-blue-50/50 dark:bg-blue-950/10 text-blue-900 dark:text-blue-300";
      case "break":
        return "border-l-4 border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/10 text-emerald-900 dark:text-emerald-300";
      case "gap":
        return "border-l-4 border-slate-300 bg-slate-100/50 dark:bg-zinc-900/50 text-slate-500 dark:text-zinc-400 border-dashed";
      default:
        return "border-l-4 border-slate-400 bg-slate-50 dark:bg-zinc-900 text-slate-500 dark:text-zinc-400";
    }
  };

  const getTimelineIcon = (type: string) => {
    switch (type) {
      case "assembly":
        return <Volume2 className="h-4 w-4 text-amber-600 dark:text-amber-400" />;
      case "special":
        return <Sparkles className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />;
      case "jp":
        return <Clock className="h-4 w-4 text-blue-600 dark:text-blue-400" />;
      case "break":
        return <Coffee className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />;
      default:
        return <Info className="h-4 w-4 text-slate-400" />;
    }
  };

  // List of tabs corresponding exactly to spec
  const menuItems = [
    { id: "identitas-sekolah", label: "0. Identitas Sekolah", icon: School },
    { id: "hari-aktif", label: "1. Hari Aktif", icon: Calendar },
    { id: "jam-sekolah", label: "2. Jam Sekolah", icon: Clock },
    { id: "struktur-jp", label: "3. Struktur JP", icon: Sliders },
    { id: "struktur-harian", label: "4. Struktur Harian", icon: Volume2 },
    { id: "waktu-istirahat", label: "5. Waktu Istirahat", icon: Coffee },
    ...(canAccessTeachingSettings ? [{ id: "absensi-mengajar", label: "6. Kebijakan Absensi Mengajar", icon: UserCheck }] : []),
    { id: "hari-libur", label: "7. Hari Libur Khusus", icon: ShieldAlert },
    { id: "cetak-rapor", label: "8. Pengaturan Cetak Rapor", icon: Printer },
    ...(isStrictAdmin ? [{ id: "urutan-mapel" as const, label: "8b. Pengaturan Urutan Mata Pelajaran", icon: ListOrdered }] : []),
    { id: "simpan", label: "9. Simpan Pengaturan", icon: Save },
    { id: "riwayat", label: "10. Riwayat & Rollback", icon: RotateCcw },
  ];

  const isScheduleTab = [
    "hari-aktif",
    "jam-sekolah",
    "struktur-jp",
    "kegiatan-rutin",
    "struktur-harian",
    "waktu-istirahat",
    "simpan"
  ].includes(activeTab);

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 p-4 md:p-6 lg:p-8 dark:bg-zinc-950 text-slate-900 dark:text-zinc-50 font-sans">
      
      {/* Visual Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-xl font-black tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <SettingsIcon className="h-6 w-6 text-indigo-600 dark:text-indigo-500" />
            Pengaturan Sekolah (School Settings)
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Konfigurasi pusat hari aktif, jam sekolah, struktur JP, kegiatan rutin harian, dan waktu istirahat.
          </p>
        </div>

        {hasWriteAccess && (
          <div className="flex flex-wrap items-center gap-2">
            {hasUnsavedChanges && (
              <>
                <button
                  type="button"
                  onClick={handleResetLocalSettings}
                  className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-zinc-200 bg-slate-200/70 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 rounded-xl transition-all cursor-pointer"
                  title="Batalkan perubahan yang belum disimpan"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                  Urungkan (Reset)
                </button>

                <button
                  type="button"
                  onClick={() => setShowPreviewModal(true)}
                  className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-900/40 rounded-xl transition-all cursor-pointer"
                >
                  <Eye className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                  Pratinjau Diff
                </button>
              </>
            )}

            <button
              onClick={() => setShowPreviewModal(true)}
              disabled={isUpdating || !!routineOverlapError || !!breakOverlapError}
              className="flex items-center gap-2 px-5 py-2 text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl shadow-md transition-all cursor-pointer disabled:opacity-50"
            >
              {isUpdating ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              {hasUnsavedChanges ? "Pratinjau & Simpan" : "Simpan Pengaturan"}
            </button>
          </div>
        )}
      </div>

      {/* Role Alert Badge */}
      {!hasWriteAccess && (
        <div className="mb-6 p-3.5 bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/40 rounded-2xl flex gap-3 text-xs text-amber-800 dark:text-amber-300">
          <ShieldAlert className="h-5 w-5 shrink-0 text-amber-600" />
          <div>
            <p className="font-bold">Mode Lihat Saja (Read-Only)</p>
            <p className="mt-0.5">Anda tidak memiliki hak akses sebagai Administrator atau Operator. Anda dapat meninjau jadwal tetapi tidak dapat menyimpan perubahan.</p>
          </div>
        </div>
      )}

      {/* Overlap Warning Banners */}
      {routineOverlapError && (
        <div className="mb-6 p-3.5 bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/40 rounded-2xl flex gap-3 text-xs text-rose-800 dark:text-rose-300 animate-pulse">
          <AlertCircle className="h-5 w-5 shrink-0 text-rose-500" />
          <div>
            <p className="font-bold">Peringatan Bentrok Kegiatan Rutin!</p>
            <p className="mt-0.5">{routineOverlapError}</p>
          </div>
        </div>
      )}

      {breakOverlapError && (
        <div className="mb-6 p-3.5 bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/40 rounded-2xl flex gap-3 text-xs text-rose-800 dark:text-rose-300 animate-pulse">
          <AlertCircle className="h-5 w-5 shrink-0 text-rose-500" />
          <div>
            <p className="font-bold">Peringatan Bentrok Istirahat!</p>
            <p className="mt-0.5">{breakOverlapError}</p>
          </div>
        </div>
      )}

      {/* THREE-COLUMN BENTO GRID */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        
        {/* COLUMN 1: SIDEBAR SUBMENU (3 COLS) */}
        <div className="lg:col-span-3 space-y-2">
          <div className="bg-white dark:bg-zinc-900 p-4 rounded-2xl border border-slate-150 dark:border-zinc-800 shadow-xs">
            <h3 className="text-[10px] font-bold text-slate-400 dark:text-zinc-500 uppercase tracking-wider mb-3 px-2">Menu Pengaturan</h3>
            <div className="flex flex-col gap-1">
              {menuItems.map((item) => {
                const IconComponent = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => setActiveTab(item.id)}
                    className={`w-full flex items-center justify-between px-3.5 py-2.5 text-xs font-semibold rounded-xl transition-all text-left cursor-pointer ${
                      isActive
                        ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/20 dark:text-indigo-400 border border-indigo-100/50 dark:border-indigo-950/50"
                        : "text-slate-600 dark:text-zinc-400 hover:bg-slate-50 dark:hover:bg-zinc-800"
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <IconComponent className={`h-4 w-4 ${isActive ? "text-indigo-600 dark:text-indigo-400" : "text-slate-400"}`} />
                      <span>{item.label}</span>
                    </div>
                    <ChevronRight className={`h-3.5 w-3.5 opacity-60 transition-transform ${isActive ? "translate-x-0.5" : ""}`} />
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* COLUMN 2: ACTIVE TAB CONTENT */}
        <div className={`${isScheduleTab ? "lg:col-span-5" : "lg:col-span-9"} space-y-6`}>
          <div className="bg-white dark:bg-zinc-900 p-5 rounded-2xl border border-slate-150 dark:border-zinc-800 shadow-xs min-h-[460px] flex flex-col justify-between">
            
            {/* Form Fields Section */}
            <div>
              {/* 0. IDENTITAS SEKOLAH & APLIKASI */}
              {activeTab === "identitas-sekolah" && (
                <div className="space-y-5">
                  <div className="border-b border-slate-100 dark:border-zinc-850 pb-3">
                    <h2 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
                      <School className="h-4.5 w-4.5 text-indigo-600" />
                      0. Pengaturan Identitas Sekolah & Aplikasi
                    </h2>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Single Source of Truth (SSOT) untuk seluruh identitas lembaga, aplikasi, dan kepala sekolah.
                    </p>
                  </div>

                  {/* Section 1: Identitas Sekolah & Yayasan */}
                  <div className="space-y-3">
                    <h3 className="text-xs font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider flex items-center gap-1.5">
                      <Building className="w-3.5 h-3.5" />
                      Identitas Sekolah & Yayasan
                    </h3>
                    <div className="grid grid-cols-1 gap-2.5">
                      <div>
                        <label className="text-[11px] font-semibold text-slate-700 dark:text-zinc-300">Nama Yayasan</label>
                        <input
                          type="text"
                          value={identityForm.foundationName || ""}
                          onChange={(e) => setIdentityForm({ ...identityForm, foundationName: e.target.value })}
                          className="w-full mt-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-800 dark:text-zinc-100 focus:ring-2 focus:ring-indigo-500"
                          placeholder="Contoh: Yayasan Alkarim Rasyid"
                          disabled={!hasWriteAccess}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-[11px] font-semibold text-slate-700 dark:text-zinc-300">Nama Sekolah</label>
                          <input
                            type="text"
                            value={identityForm.schoolName || ""}
                            onChange={(e) => setIdentityForm({ ...identityForm, schoolName: e.target.value })}
                            className="w-full mt-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-800 dark:text-zinc-100 focus:ring-2 focus:ring-indigo-500"
                            placeholder="Contoh: SMP Alkarim Rasyid"
                            disabled={!hasWriteAccess}
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold text-slate-700 dark:text-zinc-300">Singkatan Sekolah</label>
                          <input
                            type="text"
                            value={identityForm.schoolAbbreviation || ""}
                            onChange={(e) => setIdentityForm({ ...identityForm, schoolAbbreviation: e.target.value })}
                            className="w-full mt-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-800 dark:text-zinc-100 focus:ring-2 focus:ring-indigo-500"
                            placeholder="Contoh: SMP AKR"
                            disabled={!hasWriteAccess}
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-[11px] font-semibold text-slate-700 dark:text-zinc-300">Logo Sekolah (URL / Path)</label>
                          <input
                            type="text"
                            value={identityForm.logoUrl || ""}
                            onChange={(e) => setIdentityForm({ ...identityForm, logoUrl: e.target.value })}
                            className="w-full mt-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-800 dark:text-zinc-100 focus:ring-2 focus:ring-indigo-500"
                            placeholder="/logo.png atau URL logo"
                            disabled={!hasWriteAccess}
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold text-slate-700 dark:text-zinc-300">Favicon Browser (URL / Path)</label>
                          <input
                            type="text"
                            value={identityForm.faviconUrl || ""}
                            onChange={(e) => setIdentityForm({ ...identityForm, faviconUrl: e.target.value })}
                            className="w-full mt-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-800 dark:text-zinc-100 focus:ring-2 focus:ring-indigo-500"
                            placeholder="/favicon.ico"
                            disabled={!hasWriteAccess}
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Section 2: Alamat & Kontak */}
                  <div className="space-y-3 pt-2">
                    <h3 className="text-xs font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5" />
                      Alamat & Kontak Sekolah
                    </h3>
                    <div className="grid grid-cols-1 gap-2">
                      <div>
                        <label className="text-[11px] font-semibold text-slate-700 dark:text-zinc-300">Alamat Lengkap</label>
                        <input
                          type="text"
                          value={identityForm.address || ""}
                          onChange={(e) => setIdentityForm({ ...identityForm, address: e.target.value })}
                          className="w-full mt-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-800 dark:text-zinc-100"
                          disabled={!hasWriteAccess}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-[11px] font-semibold text-slate-700 dark:text-zinc-300">Desa/Kelurahan</label>
                          <input
                            type="text"
                            value={identityForm.village || ""}
                            onChange={(e) => setIdentityForm({ ...identityForm, village: e.target.value })}
                            className="w-full mt-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-800 dark:text-zinc-100"
                            disabled={!hasWriteAccess}
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold text-slate-700 dark:text-zinc-300">Kecamatan</label>
                          <input
                            type="text"
                            value={identityForm.district || ""}
                            onChange={(e) => setIdentityForm({ ...identityForm, district: e.target.value })}
                            className="w-full mt-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-800 dark:text-zinc-100"
                            disabled={!hasWriteAccess}
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="text-[11px] font-semibold text-slate-700 dark:text-zinc-300">Kab/Kota</label>
                          <input
                            type="text"
                            value={identityForm.regency || ""}
                            onChange={(e) => setIdentityForm({ ...identityForm, regency: e.target.value })}
                            className="w-full mt-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-800 dark:text-zinc-100"
                            disabled={!hasWriteAccess}
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold text-slate-700 dark:text-zinc-300">Provinsi</label>
                          <input
                            type="text"
                            value={identityForm.province || ""}
                            onChange={(e) => setIdentityForm({ ...identityForm, province: e.target.value })}
                            className="w-full mt-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-800 dark:text-zinc-100"
                            disabled={!hasWriteAccess}
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold text-slate-700 dark:text-zinc-300">Kode Pos</label>
                          <input
                            type="text"
                            value={identityForm.postalCode || ""}
                            onChange={(e) => setIdentityForm({ ...identityForm, postalCode: e.target.value })}
                            className="w-full mt-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-800 dark:text-zinc-100"
                            disabled={!hasWriteAccess}
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-[11px] font-semibold text-slate-700 dark:text-zinc-300">Telepon / HP</label>
                          <input
                            type="text"
                            value={identityForm.phone || ""}
                            onChange={(e) => setIdentityForm({ ...identityForm, phone: e.target.value })}
                            className="w-full mt-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-800 dark:text-zinc-100"
                            disabled={!hasWriteAccess}
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold text-slate-700 dark:text-zinc-300">WhatsApp</label>
                          <input
                            type="text"
                            value={identityForm.whatsapp || ""}
                            onChange={(e) => setIdentityForm({ ...identityForm, whatsapp: e.target.value })}
                            className="w-full mt-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-800 dark:text-zinc-100"
                            disabled={!hasWriteAccess}
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-[11px] font-semibold text-slate-700 dark:text-zinc-300">Email Sekolah</label>
                          <input
                            type="text"
                            value={identityForm.email || ""}
                            onChange={(e) => setIdentityForm({ ...identityForm, email: e.target.value })}
                            className="w-full mt-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-800 dark:text-zinc-100"
                            disabled={!hasWriteAccess}
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold text-slate-700 dark:text-zinc-300">Website Resmi</label>
                          <input
                            type="text"
                            value={identityForm.website || ""}
                            onChange={(e) => setIdentityForm({ ...identityForm, website: e.target.value })}
                            className="w-full mt-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-800 dark:text-zinc-100"
                            disabled={!hasWriteAccess}
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Section 3: Identitas Kepala Sekolah */}
                  <div className="space-y-3 pt-2">
                    <h3 className="text-xs font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5" />
                      Identitas Kepala Sekolah
                    </h3>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="text-[11px] font-semibold text-slate-700 dark:text-zinc-300">Nama Kepala Sekolah</label>
                        <input
                          type="text"
                          value={identityForm.principalName || ""}
                          onChange={(e) => setIdentityForm({ ...identityForm, principalName: e.target.value })}
                          className="w-full mt-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-800 dark:text-zinc-100"
                          disabled={!hasWriteAccess}
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-semibold text-slate-700 dark:text-zinc-300">Gelar</label>
                        <input
                          type="text"
                          value={identityForm.principalDegree || ""}
                          onChange={(e) => setIdentityForm({ ...identityForm, principalDegree: e.target.value })}
                          className="w-full mt-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-800 dark:text-zinc-100"
                          disabled={!hasWriteAccess}
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-semibold text-slate-700 dark:text-zinc-300">NIP / NIY</label>
                        <input
                          type="text"
                          value={identityForm.principalNipNiy || ""}
                          onChange={(e) => setIdentityForm({ ...identityForm, principalNipNiy: e.target.value })}
                          className="w-full mt-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-800 dark:text-zinc-100"
                          disabled={!hasWriteAccess}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Section 4: Identitas Aplikasi */}
                  <div className="space-y-3 pt-2">
                    <h3 className="text-xs font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider flex items-center gap-1.5">
                      <Info className="w-3.5 h-3.5" />
                      Identitas & Versi Aplikasi
                    </h3>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[11px] font-semibold text-slate-700 dark:text-zinc-300">Nama Aplikasi</label>
                        <input
                          type="text"
                          value={identityForm.name || ""}
                          onChange={(e) => setIdentityForm({ ...identityForm, name: e.target.value })}
                          className="w-full mt-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-800 dark:text-zinc-100"
                          disabled={!hasWriteAccess}
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-semibold text-slate-700 dark:text-zinc-300">Subjudul Aplikasi</label>
                        <input
                          type="text"
                          value={identityForm.fullName || ""}
                          onChange={(e) => setIdentityForm({ ...identityForm, fullName: e.target.value })}
                          className="w-full mt-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-800 dark:text-zinc-100"
                          disabled={!hasWriteAccess}
                        />
                      </div>
                    </div>
                  </div>

                  {hasWriteAccess && (
                    <div className="pt-3 border-t border-slate-100 dark:border-zinc-850">
                      <button
                        type="button"
                        disabled={isSavingIdentity}
                        onClick={async () => {
                          setIsSavingIdentity(true);
                          try {
                            await updateIdentity(identityForm);
                            toast("Pengaturan Identitas Sekolah berhasil diperbarui!", "success");
                          } catch (err) {
                            console.error(err);
                            toast("Gagal memperbarui identitas sekolah.", "error");
                          } finally {
                            setIsSavingIdentity(false);
                          }
                        }}
                        className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-xs transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                      >
                        {isSavingIdentity ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Menyimpan Identitas...</span>
                          </>
                        ) : (
                          <>
                            <Save className="w-4 h-4" />
                            <span>Simpan Identitas Sekolah & Aplikasi</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* 1. HARI AKTIF */}
              {activeTab === "hari-aktif" && (
                <div className="space-y-4">
                  <div className="border-b border-slate-100 dark:border-zinc-850 pb-3">
                    <h2 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
                      <Calendar className="h-4.5 w-4.5 text-indigo-600" />
                      1. Hari Aktif Sekolah
                    </h2>
                    <p className="text-[11px] text-slate-400 mt-0.5">Tentukan hari kerja aktif di mana proses belajar-mengajar dapat dijadwalkan.</p>
                  </div>

                  <div className="space-y-3 pt-1">
                    <div className="flex items-center justify-between px-2">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Atur Hari Kerja</span>
                      <button
                        type="button"
                        onClick={() => handleToggleAllActiveDays(localSettings.activeDays.length !== DAYS_OF_WEEK.length)}
                        disabled={!hasWriteAccess}
                        className="text-[10px] text-indigo-600 hover:underline font-bold disabled:opacity-50"
                      >
                        {localSettings.activeDays.length === DAYS_OF_WEEK.length ? "Hapus Semua" : "Pilih Semua Hari"}
                      </button>
                    </div>

                    <div className="space-y-2">
                      {DAYS_OF_WEEK.map((day) => {
                        const isActive = localSettings.activeDays.includes(day);
                        return (
                          <label 
                            key={day}
                            className={`flex items-center justify-between p-3 border rounded-xl cursor-pointer transition-all ${
                              isActive 
                                ? "bg-indigo-50/20 border-indigo-200 dark:bg-indigo-950/5 dark:border-indigo-900/40" 
                                : "bg-slate-50/50 border-slate-200/60 dark:bg-zinc-950/50 dark:border-zinc-850"
                            }`}
                          >
                            <div className="flex items-center gap-3">
                              <input
                                type="checkbox"
                                checked={isActive}
                                onChange={() => handleToggleActiveDay(day)}
                                disabled={!hasWriteAccess}
                                className="h-4 w-4 text-indigo-600 focus:ring-indigo-500 border-slate-300 dark:border-zinc-800 rounded cursor-pointer"
                              />
                              <span className="text-xs font-bold text-slate-700 dark:text-zinc-300">{day}</span>
                            </div>
                            <span className="text-[10px] font-bold text-slate-400">
                              {isActive ? (
                                <span className="text-emerald-600 bg-emerald-50 dark:bg-emerald-950/20 px-2 py-0.5 rounded-md">AKTIF</span>
                              ) : (
                                <span className="text-slate-400 bg-slate-100 dark:bg-zinc-850 px-2 py-0.5 rounded-md">LIBUR</span>
                              )}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* 2. JAM SEKOLAH */}
              {activeTab === "jam-sekolah" && (
                <div className="space-y-4">
                  <div className="border-b border-slate-100 dark:border-zinc-850 pb-3">
                    <h2 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
                      <Clock className="h-4.5 w-4.5 text-indigo-600" />
                      2. Jam Sekolah Harian
                    </h2>
                    <p className="text-[11px] text-slate-400 mt-0.5">Konfigurasi jam masuk harian, jam pulang sekolah, dan durasi setiap Jam Pelajaran (JP).</p>
                  </div>

                  <div className="space-y-4 pt-1">
                    <div>
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5">Jam Masuk Sekolah (Bel Pembuka)</label>
                      <div className="relative">
                        <Clock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                        <input
                          type="time"
                          value={localSettings.schoolHours?.startTime || "07:00"}
                          onChange={(e) => {
                            if (!hasWriteAccess) return;
                            setLocalSettings({
                              ...localSettings,
                              schoolHours: {
                                startTime: e.target.value,
                                endTime: localSettings.schoolHours?.endTime || "14:00"
                              }
                            });
                          }}
                          className="w-full pl-10 pr-3 py-2.5 text-xs font-semibold bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-indigo-500/25"
                          disabled={!hasWriteAccess}
                        />
                      </div>
                    </div>

                    <div>
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5">Jam Pulang Sekolah (Bel Penutup)</label>
                      <div className="relative">
                        <Clock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                        <input
                          type="time"
                          value={localSettings.schoolHours?.endTime || "14:00"}
                          onChange={(e) => {
                            if (!hasWriteAccess) return;
                            setLocalSettings({
                              ...localSettings,
                              schoolHours: {
                                startTime: localSettings.schoolHours?.startTime || "07:00",
                                endTime: e.target.value
                              }
                            });
                          }}
                          className="w-full pl-10 pr-3 py-2.5 text-xs font-semibold bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-indigo-500/25"
                          disabled={!hasWriteAccess}
                        />
                      </div>
                    </div>

                    <div>
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5">Durasi 1 Jam Pelajaran (JP) dalam Menit</label>
                      <div className="relative">
                        <Sliders className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                        <input
                          type="number"
                          value={localSettings.lessonPeriod || 40}
                          onChange={(e) => {
                            if (!hasWriteAccess) return;
                            setLocalSettings({
                              ...localSettings,
                              lessonPeriod: parseInt(e.target.value, 10) || 40
                            });
                          }}
                          min="10"
                          max="120"
                          className="w-full pl-10 pr-3 py-2.5 text-xs font-semibold bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-indigo-500/25"
                          disabled={!hasWriteAccess}
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                          Toleransi Keterlambatan Presensi Guru (Menit)
                        </label>
                        <span className="text-[10px] font-mono font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-md border border-emerald-200/50 dark:border-emerald-900/40">
                          Batas: {minutesToTime(
                            timeToMinutes(localSettings.schoolHours?.startTime || "07:00") + 
                            (localSettings.teachingAttendanceSettings?.checkInToleranceMinutes ?? 15)
                          )} WIB
                        </span>
                      </div>
                      <div className="relative">
                        <Clock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-emerald-500" />
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={localSettings.teachingAttendanceSettings?.checkInToleranceMinutes ?? 15}
                          onChange={(e) => {
                            if (!hasWriteAccess) return;
                            const val = Math.max(0, parseInt(e.target.value, 10) || 0);
                            setLocalSettings({
                              ...localSettings,
                              teachingAttendanceSettings: {
                                ...(localSettings.teachingAttendanceSettings || {}),
                                checkInToleranceMinutes: val,
                                lateToleranceMinutes: val
                              }
                            });
                          }}
                          className="w-full pl-10 pr-3 py-2.5 text-xs font-semibold bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-indigo-500/25"
                          disabled={!hasWriteAccess}
                        />
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1.5 leading-relaxed">
                        Guru dianggap terlambat apabila melakukan check-in melewati jam masuk + toleransi keterlambatan.
                      </p>
                    </div>

                    <div className="p-3.5 bg-indigo-50/40 dark:bg-indigo-950/10 border border-indigo-100/50 dark:border-indigo-950/20 rounded-xl text-xs space-y-1">
                      <span className="font-bold text-indigo-900 dark:text-indigo-400">Total Durasi Operasional:</span>
                      <p className="text-slate-600 dark:text-zinc-400 text-[11px]">
                        Operasional harian berlangsung dari jam{" "}
                        <strong className="text-slate-800 dark:text-zinc-200">
                          {localSettings.schoolHours?.startTime || "07:00"}
                        </strong>{" "}
                        hingga{" "}
                        <strong className="text-slate-800 dark:text-zinc-200">
                          {localSettings.schoolHours?.endTime || "14:00"}
                        </strong>{" "}
                        (Total: {" "}
                        <strong className="text-slate-800 dark:text-zinc-200">
                          {timeToMinutes(localSettings.schoolHours?.endTime || "14:00") - timeToMinutes(localSettings.schoolHours?.startTime || "07:00")} menit
                        </strong>).
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* 3. STRUKTUR JP & PREVIEW */}
              {activeTab === "struktur-jp" && (
                <div className="space-y-4">
                  <div className="border-b border-slate-100 dark:border-zinc-850 pb-3">
                    <h2 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
                      <Sliders className="h-4.5 w-4.5 text-indigo-600" />
                      3. Perhitungan Struktur JP Otomatis
                    </h2>
                    <p className="text-[11px] text-slate-400 mt-0.5">Berikut adalah simulasi dan pembagian Jam Pelajaran (JP) otomatis berdasarkan pengaturan Anda.</p>
                  </div>

                  <div className="space-y-4 pt-1">
                    <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 dark:bg-zinc-950 p-3 rounded-xl border border-slate-200/50 dark:border-zinc-850">
                      <div>
                        <span className="text-[9px] text-slate-400 block font-bold uppercase">Jam Masuk</span>
                        <span className="font-semibold text-slate-800 dark:text-zinc-200">
                          {localSettings.schoolHours?.startTime || "07:00"} WIB
                        </span>
                      </div>
                      <div>
                        <span className="text-[9px] text-slate-400 block font-bold uppercase">Jam Pulang</span>
                        <span className="font-semibold text-slate-800 dark:text-zinc-200">
                          {localSettings.schoolHours?.endTime || "14:00"} WIB
                        </span>
                      </div>
                      <div>
                        <span className="text-[9px] text-slate-400 block font-bold uppercase">Durasi JP</span>
                        <span className="font-semibold text-slate-800 dark:text-zinc-200">
                          {localSettings.lessonPeriod || 40} Menit / JP
                        </span>
                      </div>
                      <div>
                        <span className="text-[9px] text-slate-400 block font-bold uppercase">Waktu Istirahat</span>
                        <span className="font-semibold text-slate-800 dark:text-zinc-200">
                          {localSettings.breakTimes.length} Kali Terjadwal
                        </span>
                      </div>
                    </div>

                    <div className="p-3 bg-blue-50/40 dark:bg-blue-950/10 border border-blue-100 dark:border-blue-950/20 rounded-xl text-xs flex gap-2">
                      <Info className="h-4 w-4 text-blue-500 shrink-0 mt-0.5" />
                      <p className="text-slate-600 dark:text-zinc-400 text-[11px]">
                        Sistem menghitung slot JP secara sekuensial. Jam pelajaran akan dilompati secara otomatis ketika berpapasan dengan waktu istirahat atau kegiatan rutin yang aktif pada hari tersebut.
                      </p>
                    </div>

                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Preview Alokasi Slot Hari {selectedPreviewDay}</span>
                      <div className="border border-slate-200/50 dark:border-zinc-800 rounded-xl p-2 bg-slate-50/50 dark:bg-zinc-950/30 max-h-[160px] overflow-y-auto space-y-1">
                        {previewTimeline.filter(b => b.type === "jp").map((b, idx) => (
                          <div key={idx} className="flex justify-between items-center bg-white dark:bg-zinc-900 p-2 rounded-lg border border-slate-100 dark:border-zinc-850">
                            <span className="font-bold text-xs text-slate-700 dark:text-zinc-300">{b.name}</span>
                            <span className="font-mono text-xs text-blue-600 font-bold bg-blue-50 dark:bg-blue-950/30 px-2 py-0.5 rounded">
                              {b.start} - {b.end} ({b.duration} mnt)
                            </span>
                          </div>
                        ))}
                        {previewTimeline.filter(b => b.type === "jp").length === 0 && (
                          <p className="text-xs text-slate-400 italic text-center py-4">Tidak ada JP yang muat pada hari {selectedPreviewDay}.</p>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* 4. STRUKTUR HARIAN DINAMIS */}
              {(activeTab === "struktur-harian" || activeTab === "kegiatan-rutin") && (
                <div className="space-y-4">
                  <div className="border-b border-slate-100 dark:border-zinc-850 pb-3">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
                        <Volume2 className="h-4.5 w-4.5 text-indigo-600" />
                        4. Struktur Harian Sekolah (Dinamis Per-Hari)
                      </h2>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200/50">
                        Fleksibel & Dinamis
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Tentukan rangkaian kegiatan per-hari. Jadwal KBM JP 1 dan jam istirahat otomatis berurutan secara matematis di Preview.
                    </p>
                  </div>

                  {/* Day Tabs selector */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                        Pilih Hari untuk Dikonfigurasi
                      </span>
                      <span className="text-[10px] font-medium text-slate-500">
                        Pratinjau otomatis tersinkron
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                      {DAYS_OF_WEEK.map((day) => {
                        const isSelected = selectedStructureDay === day;
                        const isDayActive = localSettings?.activeDays?.includes(day);
                        const dayStruct = (localSettings?.dailyStructures || []).find(ds => ds.day.toLowerCase() === day.toLowerCase());
                        const activeActsCount = (dayStruct?.activities || []).filter(a => a.isActive !== false).length;

                        return (
                          <button
                            key={day}
                            type="button"
                            onClick={() => {
                              setSelectedStructureDay(day);
                              setSelectedPreviewDay(day);
                            }}
                            className={`px-3 py-1.5 text-xs font-bold rounded-xl transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                              isSelected
                                ? "bg-indigo-600 text-white shadow-xs"
                                : isDayActive
                                ? "bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 hover:bg-slate-200 dark:hover:bg-zinc-700"
                                : "bg-slate-50 dark:bg-zinc-900 text-slate-400 dark:text-zinc-600 border border-dashed border-slate-200 dark:border-zinc-800"
                            }`}
                          >
                            <span>{day}</span>
                            {isDayActive && (
                              <span className={`text-[9px] px-1.5 py-0.2 rounded-full font-mono font-bold ${
                                isSelected ? "bg-white/20 text-white" : "bg-slate-200 dark:bg-zinc-700 text-slate-600 dark:text-zinc-300"
                              }`}>
                                {activeActsCount}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Day Action & Overview Bar */}
                  <div className="p-3 bg-slate-50 dark:bg-zinc-950 border border-slate-200/80 dark:border-zinc-800 rounded-xl flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-800 dark:text-zinc-200">
                        Hari {selectedStructureDay}
                      </span>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                        localSettings?.activeDays?.includes(selectedStructureDay)
                          ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400"
                          : "bg-slate-200 text-slate-600 dark:bg-zinc-800 dark:text-zinc-400"
                      }`}>
                        {localSettings?.activeDays?.includes(selectedStructureDay) ? "Hari Aktif KBM" : "Hari Libur"}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setShowCopyModal(true)}
                        disabled={!hasWriteAccess}
                        className="px-2.5 py-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/30 rounded-lg transition-all flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        title="Salin konfigurasi kegiatan hari ini ke hari lain"
                      >
                        <Copy className="h-3 w-3" />
                        <span>Salin Struktur</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleResetDayStructure(selectedStructureDay)}
                        disabled={!hasWriteAccess}
                        className="px-2.5 py-1 text-[11px] font-semibold text-slate-500 hover:text-slate-700 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-lg transition-all flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        title="Kembalikan kegiatan hari ini ke bawaan sistem"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>Reset Bawaan</span>
                      </button>
                    </div>
                  </div>

                  {/* Activities List for selectedStructureDay */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                        Daftar Kegiatan ({currentDayStructure?.activities?.length || 0})
                      </span>
                      <span className="text-[10px] text-slate-400">
                        Ubah urutan atau aktifkan/nonaktifkan
                      </span>
                    </div>

                    {(!currentDayStructure?.activities || currentDayStructure.activities.length === 0) ? (
                      <div className="p-6 text-center border border-dashed border-slate-200 dark:border-zinc-800 rounded-xl">
                        <p className="text-xs text-slate-400 italic">Belum ada kegiatan untuk hari {selectedStructureDay}.</p>
                        <p className="text-[11px] text-slate-400 mt-1">Gunakan formulir di bawah atau klik "Reset Bawaan" untuk memuat struktur awal.</p>
                      </div>
                    ) : (
                      <div className="space-y-2 max-h-[340px] overflow-y-auto pr-0.5">
                        {currentDayStructure.activities.map((item, index) => {
                          const isEditing = editingActivityId === item.id;
                          const actStart = item.startTime || "07:00";
                          const actDur = item.durationMinutes || 10;
                          const actEnd = item.endTime || minutesToTime(timeToMinutes(actStart) + actDur);

                          return (
                            <div
                              key={item.id}
                              className={`p-2.5 rounded-xl border transition-all ${
                                item.isActive === false
                                  ? "bg-slate-50/60 dark:bg-zinc-950/40 border-slate-200/60 dark:border-zinc-800/60 opacity-60"
                                  : "bg-white dark:bg-zinc-900 border-slate-200/80 dark:border-zinc-800 shadow-2xs"
                              }`}
                            >
                              {isEditing ? (
                                <div className="space-y-2">
                                  <div className="grid grid-cols-2 gap-2">
                                    <div>
                                      <label className="text-[9px] font-bold text-slate-400 block mb-0.5">Nama</label>
                                      <input
                                        type="text"
                                        value={editActivityName}
                                        onChange={(e) => setEditActivityName(e.target.value)}
                                        className="w-full px-2 py-1 text-xs bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-700 rounded-lg"
                                      />
                                    </div>
                                    <div>
                                      <label className="text-[9px] font-bold text-slate-400 block mb-0.5">Kategori</label>
                                      <select
                                        value={editActivityType}
                                        onChange={(e) => setEditActivityType(e.target.value as DailyActivityType)}
                                        className="w-full px-2 py-1 text-xs bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-700 rounded-lg"
                                      >
                                        <option value="UPACARA">Upacara</option>
                                        <option value="APEL">Apel Pagi</option>
                                        <option value="HALAQOH">Halaqoh / Tahfidz</option>
                                        <option value="IBADAH">Ibadah / Sholat Dhuha</option>
                                        <option value="SENAM">Senam Pagi</option>
                                        <option value="ISTIRAHAT">Waktu Istirahat</option>
                                        <option value="KEGIATAN_SEKOLAH">Kegiatan Sekolah</option>
                                        <option value="LAINNYA">Lainnya</option>
                                      </select>
                                    </div>
                                  </div>
                                  <div className="grid grid-cols-3 gap-2 items-center">
                                    <div>
                                      <label className="text-[9px] font-bold text-slate-400 block mb-0.5">Mulai</label>
                                      <input
                                        type="time"
                                        value={editActivityStart}
                                        onChange={(e) => setEditActivityStart(e.target.value)}
                                        className="w-full px-2 py-1 text-xs font-mono bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-700 rounded-lg"
                                      />
                                    </div>
                                    <div>
                                      <label className="text-[9px] font-bold text-slate-400 block mb-0.5">Durasi (Mnt)</label>
                                      <input
                                        type="number"
                                        value={editActivityDuration}
                                        onChange={(e) => setEditActivityDuration(parseInt(e.target.value, 10) || 10)}
                                        className="w-full px-2 py-1 text-xs font-mono bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-700 rounded-lg"
                                        min="5"
                                        max="180"
                                      />
                                    </div>
                                    <div className="flex items-center justify-end gap-1 pt-3.5">
                                      <button
                                        type="button"
                                        onClick={handleSaveEditActivity}
                                        className="p-1.5 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-zinc-800 rounded-lg"
                                        title="Simpan"
                                      >
                                        <Check className="h-4 w-4" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setEditingActivityId(null)}
                                        className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-zinc-800 rounded-lg"
                                        title="Batal"
                                      >
                                        <X className="h-4 w-4" />
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              ) : (
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 min-w-0">
                                    {/* Move buttons */}
                                    <div className="flex flex-col gap-0.5 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => handleMoveActivity(index, "up")}
                                        disabled={index === 0 || !hasWriteAccess}
                                        className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 disabled:opacity-20"
                                        title="Geser Naik"
                                      >
                                        <ArrowUp className="h-3 w-3" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleMoveActivity(index, "down")}
                                        disabled={index === (currentDayStructure.activities.length - 1) || !hasWriteAccess}
                                        className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 disabled:opacity-20"
                                        title="Geser Turun"
                                      >
                                        <ArrowDown className="h-3 w-3" />
                                      </button>
                                    </div>

                                    {/* Active toggle switch */}
                                    <input
                                      type="checkbox"
                                      checked={item.isActive !== false}
                                      onChange={(e) => handleToggleActivityActive(item.id, e.target.checked)}
                                      disabled={!hasWriteAccess}
                                      className="h-4 w-4 rounded text-indigo-600 focus:ring-indigo-500 cursor-pointer shrink-0"
                                      title={item.isActive !== false ? "Aktif (klik untuk nonaktifkan)" : "Nonaktif (klik untuk aktifkan)"}
                                    />

                                    {/* Name & Badge */}
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className={`text-xs font-bold truncate ${item.isActive === false ? "line-through text-slate-400" : "text-slate-800 dark:text-zinc-100"}`}>
                                          {item.name}
                                        </span>
                                        <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 uppercase">
                                          {item.type}
                                        </span>
                                      </div>
                                      <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                                        {actStart} - {actEnd} ({actDur} mnt)
                                      </div>
                                    </div>
                                  </div>

                                  {/* Actions */}
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => handleStartEditActivity(item)}
                                      disabled={!hasWriteAccess}
                                      className="p-1.5 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 rounded-lg transition-all disabled:opacity-30 cursor-pointer"
                                      title="Edit kegiatan"
                                    >
                                      <Edit2 className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteActivity(item.id)}
                                      disabled={!hasWriteAccess}
                                      className="p-1.5 text-slate-400 hover:text-rose-500 rounded-lg transition-all disabled:opacity-30 cursor-pointer"
                                      title="Hapus kegiatan"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Add Activity Form */}
                  {hasWriteAccess && (
                    <div className="p-3.5 bg-slate-50 dark:bg-zinc-950 border border-slate-200/80 dark:border-zinc-850 rounded-2xl space-y-2.5">
                      <span className="text-[10px] font-bold text-slate-600 dark:text-zinc-300 uppercase tracking-wider block">
                        + Tambah Kegiatan ke Hari {selectedStructureDay}
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="text-[9px] font-bold text-slate-400 block mb-0.5">Nama Kegiatan</label>
                          <input
                            type="text"
                            placeholder="Contoh: Upacara, Sholat Dhuha, Senam"
                            value={newActivityName}
                            onChange={(e) => setNewActivityName(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-lg focus:outline-hidden"
                          />
                        </div>
                        <div>
                          <label className="text-[9px] font-bold text-slate-400 block mb-0.5">Kategori Kegiatan</label>
                          <select
                            value={newActivityType}
                            onChange={(e) => setNewActivityType(e.target.value as DailyActivityType)}
                            className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-lg focus:outline-hidden"
                          >
                            <option value="UPACARA">Upacara</option>
                            <option value="APEL">Apel Pagi</option>
                            <option value="HALAQOH">Halaqoh / Tahfidz</option>
                            <option value="IBADAH">Ibadah / Sholat Dhuha</option>
                            <option value="SENAM">Senam Pagi</option>
                            <option value="ISTIRAHAT">Waktu Istirahat</option>
                            <option value="KEGIATAN_SEKOLAH">Kegiatan Sekolah</option>
                            <option value="LAINNYA">Lainnya</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-[9px] font-bold text-slate-400 block mb-0.5">Jam Mulai</label>
                          <input
                            type="time"
                            value={newActivityStart}
                            onChange={(e) => setNewActivityStart(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs font-semibold bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-lg focus:outline-hidden"
                          />
                        </div>
                        <div>
                          <label className="text-[9px] font-bold text-slate-400 block mb-0.5">Durasi (Menit)</label>
                          <input
                            type="number"
                            value={newActivityDuration}
                            onChange={(e) => setNewActivityDuration(parseInt(e.target.value, 10) || 15)}
                            className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-lg focus:outline-hidden"
                            min="5"
                            max="180"
                          />
                        </div>
                      </div>

                      <div className="flex justify-end pt-1">
                        <button
                          type="button"
                          onClick={handleAddActivityToDay}
                          className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg cursor-pointer"
                        >
                          <Plus className="h-3.5 w-3.5" /> Tambahkan ke Hari {selectedStructureDay}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Save button footer */}
                  {hasWriteAccess && (
                    <div className="flex justify-end pt-3 border-t border-slate-100 dark:border-zinc-850 mt-4">
                      <button
                        type="button"
                        onClick={handleSaveAllSettings}
                        disabled={isUpdating}
                        className="flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-xs transition-all cursor-pointer disabled:opacity-50"
                      >
                        {isUpdating ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                        Simpan Perubahan Struktur Harian
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* 5. WAKTU ISTIRAHAT */}
              {activeTab === "waktu-istirahat" && (
                <div className="space-y-4">
                  <div className="border-b border-slate-100 dark:border-zinc-850 pb-3">
                    <h2 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
                      <Coffee className="h-4.5 w-4.5 text-indigo-600" />
                      5. Konfigurasi Waktu Istirahat
                    </h2>
                    <p className="text-[11px] text-slate-400 mt-0.5">Atur slot istirahat siswa. Anda dapat menambah waktu istirahat sebanyak yang dibutuhkan tanpa batasan.</p>
                  </div>

                  <div className="space-y-4 pt-1">
                    {/* Breaks list table */}
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-zinc-800 text-[10px] text-slate-400 uppercase tracking-wider font-bold">
                            <th className="py-2">Nama Istirahat</th>
                            <th className="py-2 text-right">Jam Mulai</th>
                            <th className="py-2 text-right">Jam Selesai</th>
                            <th className="py-2 text-right">Durasi (Otomatis)</th>
                            <th className="py-2 text-right">Aksi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-zinc-850">
                          {localSettings.breakTimes.map((item) => {
                            const isEditing = editingBreakId === item.id;
                            return (
                              <tr key={item.id} className="hover:bg-slate-50/40 dark:hover:bg-zinc-850/20">
                                <td className="py-3 font-semibold text-slate-800 dark:text-zinc-200">
                                  {isEditing ? (
                                    <input
                                      type="text"
                                      value={editBreakName}
                                      onChange={(e) => setEditBreakName(e.target.value)}
                                      className="px-2 py-1 bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded text-xs w-28"
                                    />
                                  ) : (
                                    item.name
                                  )}
                                </td>
                                <td className="py-3 text-right font-mono text-[11px]">
                                  {isEditing ? (
                                    <input
                                      type="time"
                                      value={editBreakStart}
                                      onChange={(e) => setEditBreakStart(e.target.value)}
                                      className="px-1.5 py-0.5 bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded text-xs"
                                    />
                                  ) : (
                                    item.start
                                  )}
                                </td>
                                <td className="py-3 text-right font-mono text-[11px]">
                                  {isEditing ? (
                                    <input
                                      type="time"
                                      value={editBreakEnd}
                                      onChange={(e) => setEditBreakEnd(e.target.value)}
                                      className="px-1.5 py-0.5 bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded text-xs"
                                    />
                                  ) : (
                                    item.end
                                  )}
                                </td>
                                <td className="py-3 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                                  {isEditing ? (
                                    <span className="text-slate-400 text-[10px] italic">Otomatis</span>
                                  ) : (
                                    `${item.duration} Menit`
                                  )}
                                </td>
                                <td className="py-3 text-right">
                                  {isEditing ? (
                                    <div className="flex justify-end gap-1">
                                      <button onClick={handleSaveEditBreak} className="p-1 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-zinc-800 rounded">
                                        <Check className="h-3.5 w-3.5" />
                                      </button>
                                      <button onClick={() => setEditingBreakId(null)} className="p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-zinc-800 rounded">
                                        <X className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="flex justify-end gap-1">
                                      <button
                                        onClick={() => handleStartEditBreak(item)}
                                        disabled={!hasWriteAccess}
                                        className="p-1 text-slate-500 hover:text-indigo-600 dark:text-zinc-400 dark:hover:text-indigo-400 disabled:opacity-50"
                                      >
                                        <Edit2 className="h-3.5 w-3.5" />
                                      </button>
                                      <button
                                        onClick={() => handleDeleteBreak(item.id)}
                                        disabled={!hasWriteAccess}
                                        className="p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-zinc-800 rounded disabled:opacity-50"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                          {localSettings.breakTimes.length === 0 && (
                            <tr>
                              <td colSpan={5} className="text-center py-6 text-slate-400 italic bg-slate-50 dark:bg-zinc-950/20 rounded-xl">
                                Belum ada waktu istirahat terdaftar. Silakan tambah istirahat di bawah.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>

                    {/* Add break form */}
                    {hasWriteAccess && (
                      <div className="p-4 bg-slate-50 dark:bg-zinc-950 border border-slate-150 dark:border-zinc-850 rounded-2xl space-y-3 mt-2">
                        <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider block">Tambah Waktu Istirahat Baru</span>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="text-[9px] font-bold text-slate-400 block mb-1">Nama Istirahat</label>
                            <input
                              type="text"
                              placeholder="Istirahat 1 / Dzuhur"
                              value={newBreakName}
                              onChange={(e) => setNewBreakName(e.target.value)}
                              className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-lg focus:outline-hidden"
                            />
                          </div>
                          <div>
                            <label className="text-[9px] font-bold text-slate-400 block mb-1">Jam Mulai</label>
                            <input
                              type="time"
                              value={newBreakStart}
                              onChange={(e) => setNewBreakStart(e.target.value)}
                              className="w-full px-2.5 py-1.5 text-xs font-semibold bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-lg focus:outline-hidden"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="text-[9px] font-bold text-slate-400 block mb-1">Jam Selesai</label>
                            <input
                              type="time"
                              value={newBreakEnd}
                              onChange={(e) => setNewBreakEnd(e.target.value)}
                              className="w-full px-2.5 py-1.5 text-xs font-semibold bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-lg focus:outline-hidden"
                            />
                          </div>
                          <div>
                            <label className="text-[9px] font-bold text-slate-400 block mb-1">Keterangan (Optional)</label>
                            <input
                              type="text"
                              placeholder="Keterangan singkat"
                              value={newBreakDesc}
                              onChange={(e) => setNewBreakDesc(e.target.value)}
                              className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-lg focus:outline-hidden"
                            />
                          </div>
                        </div>

                        <div className="flex justify-between items-center pt-1">
                          <span className="text-[10px] text-slate-400 font-mono">
                            Durasi dihitung otomatis: {timeToMinutes(newBreakEnd) - timeToMinutes(newBreakStart) > 0 ? `${timeToMinutes(newBreakEnd) - timeToMinutes(newBreakStart)} menit` : "Jam tidak valid"}
                          </span>
                          <button
                            type="button"
                            onClick={handleAddBreak}
                            className="flex items-center gap-1 px-3.5 py-1.5 text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" /> Tambah Istirahat
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* 6. KEBIJAKAN ABSENSI MENGAJAR */}
              {activeTab === "absensi-mengajar" && canAccessTeachingSettings && localSettings && (
                <TeachingAttendanceSettingsPanel
                  localSettings={localSettings}
                  setLocalSettings={setLocalSettings}
                  canEdit={canEditTeachingSettings}
                  userRoleDisplay={isKepalaSekolah ? "Kepala Sekolah" : isWakakur ? "Waka Kurikulum" : "Administrator"}
                  historyItems={historyItems}
                />
              )}

              {/* 7. HARI LIBUR KHUSUS PLACEHOLDER */}
              {activeTab === "hari-libur" && (
                <div className="space-y-4">
                  <div className="border-b border-slate-100 dark:border-zinc-850 pb-3">
                    <h2 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
                      <ShieldAlert className="h-4.5 w-4.5 text-indigo-600" />
                      6. Hari Libur Khusus (Placeholder)
                    </h2>
                    <p className="text-[11px] text-slate-400 mt-0.5">Penetapan kalender hari libur nasional atau libur khusus sekolah agar scheduler tidak mengisi jadwal.</p>
                  </div>

                  <div className="py-10 text-center space-y-3">
                    <div className="inline-flex items-center justify-center h-12 w-12 rounded-full bg-indigo-50 dark:bg-indigo-950/30 text-indigo-600">
                      <Calendar className="h-6 w-6" />
                    </div>
                    <div className="space-y-1">
                      <h4 className="text-xs font-bold text-slate-700 dark:text-zinc-300">Modul Kalender Libur Sekolah</h4>
                      <p className="text-[10px] text-slate-400 max-w-xs mx-auto">
                        Fitur kalender penanda hari libur khusus nasional sedang disempurnakan dan akan diintegrasikan dengan Auto Scheduler di patch mendatang.
                      </p>
                    </div>
                    <span className="inline-block text-[9px] font-bold px-3 py-1 bg-amber-500/10 text-amber-600 dark:text-amber-400 rounded-md">Segera Hadir / Placeholder</span>
                  </div>
                </div>
              )}

              {/* 8. PENGATURAN CETAK RAPOR */}
              {activeTab === "cetak-rapor" && <ERaporPrintSettingsPanel />}

              {/* 8b. PENGATURAN URUTAN MATA PELAJARAN RAPOR (ADMIN ONLY) */}
              {activeTab === "urutan-mapel" && <ERaporSubjectOrderPanel />}

              {/* 9. SIMPAN PENGATURAN */}
              {activeTab === "simpan" && (
                <div className="space-y-4">
                  <div className="border-b border-slate-100 dark:border-zinc-850 pb-3">
                    <h2 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
                      <Save className="h-4.5 w-4.5 text-indigo-600" />
                      7. Tinjau & Simpan Pengaturan
                    </h2>
                    <p className="text-[11px] text-slate-400 mt-0.5">Tinjau kembali ringkasan konfigurasi sebelum menyimpannya ke database cloud Firestore.</p>
                  </div>

                  <div className="p-4 bg-slate-50 dark:bg-zinc-950 border border-slate-150 dark:border-zinc-850 rounded-2xl text-xs space-y-3.5 pt-3">
                    <h4 className="font-bold text-slate-700 dark:text-zinc-300 uppercase text-[9px] tracking-wider flex items-center gap-1.5">
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      Ringkasan Konfigurasi Sekolah:
                    </h4>
                    
                    <ul className="space-y-2 text-slate-600 dark:text-zinc-400">
                      <li className="flex justify-between border-b border-slate-100 dark:border-zinc-900 pb-1.5">
                        <span>Hari Aktif Sekolah:</span>
                        <strong className="text-slate-800 dark:text-zinc-200">
                          {localSettings.activeDays.length === DAYS_OF_WEEK.length ? "Semua Hari" : localSettings.activeDays.join(", ")}
                        </strong>
                      </li>
                      <li className="flex justify-between border-b border-slate-100 dark:border-zinc-900 pb-1.5">
                        <span>Jam Masuk & Pulang:</span>
                        <strong className="text-slate-800 dark:text-zinc-200">
                          {localSettings.schoolHours?.startTime || "07:00"} - {localSettings.schoolHours?.endTime || "14:00"} WIB
                        </strong>
                      </li>
                      <li className="flex justify-between border-b border-slate-100 dark:border-zinc-900 pb-1.5">
                        <span>Durasi Belajar per JP:</span>
                        <strong className="text-slate-800 dark:text-zinc-200">
                          {localSettings.lessonPeriod || 40} Menit
                        </strong>
                      </li>
                      <li className="flex justify-between border-b border-slate-100 dark:border-zinc-900 pb-1.5">
                        <span>Jumlah Istirahat Terdaftar:</span>
                        <strong className="text-slate-800 dark:text-zinc-200">
                          {localSettings.breakTimes.length} Kali
                        </strong>
                      </li>
                      <li className="flex justify-between border-b border-slate-100 dark:border-zinc-900 pb-1.5">
                        <span>Jumlah Kegiatan Rutin Aktif:</span>
                        <strong className="text-slate-800 dark:text-zinc-200">
                          {localSettings.routineActivities?.filter(r => r.enabled).length || 0} Terjadwal
                        </strong>
                      </li>
                      <li className="flex justify-between border-b border-slate-100 dark:border-zinc-900 pb-1.5">
                        <span>Kebijakan Absensi Mengajar:</span>
                        <strong className="text-indigo-600 dark:text-indigo-400 capitalize">
                          Toleransi {localSettings.teachingAttendanceSettings?.checkInToleranceMinutes || 15}m ({localSettings.teachingAttendanceSettings?.approvalMethod || 'hybrid'})
                        </strong>
                      </li>
                    </ul>

                    {/* Operational indicators */}
                    <div className="flex gap-2 p-2.5 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-[11px] text-emerald-800 dark:text-emerald-300">
                      <UserCheck className="h-4 w-4 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-bold">Database Sinkronisasi</span>
                        <p className="text-[10px] opacity-90 mt-0.5">Seluruh perubahan akan langsung didistribusikan ke database cloud dan modul Auto Scheduler.</p>
                      </div>
                    </div>
                  </div>
                </div>
              )}
              {/* 8. RIWAYAT & ROLLBACK */}
              {activeTab === "riwayat" && (
                <div className="space-y-4">
                  <div className="border-b border-slate-100 dark:border-zinc-850 pb-3 flex items-center justify-between">
                    <div>
                      <h2 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
                        <RotateCcw className="h-4.5 w-4.5 text-indigo-600" />
                        8. Riwayat & Rollback Pengaturan
                      </h2>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Lihat riwayat perubahan versi sebelumnya dan pulihkan (rollback) pengaturan jika versi baru tidak sesuai.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={fetchHistoryItems}
                      disabled={isLoadingHistory}
                      className="p-1.5 text-slate-500 hover:text-indigo-600 dark:text-zinc-400 rounded-lg border border-slate-200 dark:border-zinc-800"
                      title="Refresh Riwayat"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${isLoadingHistory ? "animate-spin" : ""}`} />
                    </button>
                  </div>

                  {isLoadingHistory ? (
                    <div className="py-12 text-center text-xs text-slate-400 flex flex-col items-center gap-2">
                      <RefreshCw className="h-5 w-5 animate-spin text-indigo-600" />
                      <span>Memuat riwayat pengaturan...</span>
                    </div>
                  ) : historyItems.length === 0 ? (
                    <div className="py-10 text-center space-y-2 bg-slate-50 dark:bg-zinc-950/20 rounded-2xl border border-dashed border-slate-200 dark:border-zinc-800">
                      <History className="h-8 w-8 text-slate-300 dark:text-zinc-700 mx-auto" />
                      <p className="text-xs font-semibold text-slate-600 dark:text-zinc-400">Belum Ada Riwayat Tersimpan</p>
                      <p className="text-[10px] text-slate-400 max-w-xs mx-auto">
                        Setiap kali Anda menyimpan pengaturan sekolah, snapshot otomatis tersimpan di sini untuk keperluan rollback/undo.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3 max-h-[460px] overflow-y-auto pr-1">
                      {historyItems.map((item) => {
                        const savedDateStr = new Date(item.savedAt).toLocaleString('id-ID', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit'
                        });

                        return (
                          <div
                            key={item.id}
                            className="p-3.5 bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-2xl space-y-2 shadow-2xs hover:border-indigo-300 transition-all"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="text-xs font-bold text-slate-800 dark:text-zinc-100">{savedDateStr}</span>
                                  <span className="text-[9px] font-bold px-2 py-0.5 bg-indigo-50 dark:bg-indigo-950/30 text-indigo-600 dark:text-indigo-400 rounded-md">
                                    Oleh: {item.operatorName}
                                  </span>
                                </div>
                                <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1">{item.description}</p>
                              </div>

                              {hasWriteAccess && (
                                <button
                                  type="button"
                                  onClick={() => handleRollbackVersion(item)}
                                  disabled={isRollbacking}
                                  className="flex items-center gap-1 px-3 py-1.5 text-[11px] font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 dark:bg-amber-950/30 dark:text-amber-300 border border-amber-200 dark:border-amber-900/40 rounded-xl transition-all cursor-pointer disabled:opacity-50 shrink-0"
                                >
                                  {isRollbacking ? (
                                    <RefreshCw className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <RotateCcw className="h-3 w-3 text-amber-600" />
                                  )}
                                  Rollback Ke Versi Ini
                                </button>
                              )}
                            </div>

                            {/* Summary Metrics */}
                            <div className="grid grid-cols-3 gap-2 pt-1 border-t border-slate-100 dark:border-zinc-900 text-[10px] text-slate-600 dark:text-zinc-400">
                              <div>
                                <span className="text-slate-400 block text-[9px]">Jam Sekolah:</span>
                                <strong>{item.settings.schoolHours?.startTime || item.settings.startTime || "07:00"} - {item.settings.schoolHours?.endTime || item.settings.endTime || "14:00"}</strong>
                              </div>
                              <div>
                                <span className="text-slate-400 block text-[9px]">Durasi 1 JP:</span>
                                <strong>{item.settings.lessonPeriod || item.settings.jpDuration || 40} Menit</strong>
                              </div>
                              <div>
                                <span className="text-slate-400 block text-[9px]">Hari Aktif:</span>
                                <strong>{item.settings.activeDays?.length || 0} Hari</strong>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Bottom Actions inside Form card */}
            {hasWriteAccess && (
              <div className="border-t border-slate-100 dark:border-zinc-800 pt-4 mt-6">
                <button
                  type="button"
                  onClick={handleSaveAllSettings}
                  disabled={isUpdating}
                  className="w-full flex items-center justify-center gap-2 py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold shadow-sm transition-all disabled:opacity-50 cursor-pointer text-xs"
                >
                  {isUpdating ? (
                    <RefreshCw className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  Terapkan & Simpan Pengaturan
                </button>
              </div>
            )}
          </div>
        </div>

        {/* COLUMN 3: REAL-TIME AUTOMATIC PREVIEW PANEL (4 COLS) */}
        {isScheduleTab && (
          <div className="lg:col-span-4 space-y-4">
            <div className="bg-white dark:bg-zinc-900 p-5 rounded-2xl border border-slate-150 dark:border-zinc-800 shadow-xs sticky top-4">
              <div className="border-b border-slate-100 dark:border-zinc-850 pb-3 mb-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-bold uppercase text-slate-500 tracking-wider flex items-center gap-1.5">
                    <Sliders className="h-4 w-4 text-indigo-600" />
                    Preview Struktur Harian
                  </h2>
                </div>
                <p className="text-[10px] text-slate-400 mt-1">
                  Visualisasi pembagian waktu belajar SMP Alkarim Rasyid dihitung otomatis berdasarkan input Anda.
                </p>
              </div>

              {/* Day Selector Tabs */}
              <div className="flex gap-1 overflow-x-auto pb-2 border-b border-slate-100 dark:border-zinc-850/50 mb-3">
                {localSettings?.activeDays?.map((day) => {
                  const isSelected = selectedPreviewDay === day;
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => setSelectedPreviewDay(day)}
                      className={`px-3 py-1 rounded-lg text-[10px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                        isSelected
                          ? "bg-indigo-600 text-white shadow-xs"
                          : "bg-slate-50 text-slate-500 hover:bg-slate-100 dark:bg-zinc-950 dark:text-zinc-400"
                      }`}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>

              {/* Timeline Blocks List */}
              <div className="relative border-l border-slate-150 dark:border-zinc-800 ml-2.5 pl-4 space-y-3 py-1 max-h-[380px] overflow-y-auto">
                {previewTimeline.map((block, index) => {
                  return (
                    <div key={index} className="relative">
                      {/* Bullet marker */}
                      <div className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full border border-white dark:border-zinc-900 bg-slate-300 dark:bg-zinc-700 flex items-center justify-center z-10" />
                      
                      <div className={`p-2.5 rounded-xl border text-[11px] ${getTimelineItemStyle(block.type)}`}>
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-1.5 font-bold">
                            {getTimelineIcon(block.type)}
                            <span>{block.name}</span>
                          </div>
                          <span className="text-[9px] font-mono font-bold bg-white/60 dark:bg-zinc-900/50 px-1.5 py-0.5 rounded">
                            {block.start} - {block.end}
                          </span>
                        </div>
                        <div className="text-[9px] opacity-85 mt-1 flex justify-between">
                          <span>Durasi: {block.duration} Mnt</span>
                          {block.type === "jp" && <span className="font-black text-blue-600 dark:text-blue-400">Jam Pelajaran</span>}
                          {block.type === "assembly" && <span className="font-bold text-amber-600 dark:text-amber-400">Apel Pagi</span>}
                          {block.type === "special" && <span className="font-bold text-indigo-600 dark:text-indigo-400">Kegiatan Khusus</span>}
                          {block.type === "break" && <span className="font-bold text-emerald-600 dark:text-emerald-400">Waktu Istirahat</span>}
                          {block.type === "gap" && <span className="font-medium text-slate-400 italic">Jeda</span>}
                          {block.type === "end" && <span className="font-bold text-slate-500">Pulang</span>}
                        </div>
                      </div>
                    </div>
                  );
                })}
                {previewTimeline.length === 0 && (
                  <p className="text-xs text-slate-400 italic py-6 text-center">Silakan aktifkan hari di tab Hari Aktif untuk melihat preview struktur jadwal.</p>
                )}
              </div>
            </div>
          </div>
        )}

      </div>

      {/* MODAL SALIN STRUKTUR HARIAN */}
      {showCopyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in">
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-2xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-zinc-800 pb-3">
              <div className="flex items-center gap-2">
                <Copy className="h-4 w-4 text-indigo-600" />
                <h3 className="text-sm font-bold text-slate-800 dark:text-zinc-100">
                  Salin Struktur Hari {selectedStructureDay}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => { setShowCopyModal(false); setCopyTargetDays([]); }}
                className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-zinc-300 rounded-lg cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Pilih hari tujuan yang akan menerima salinan daftar kegiatan dari hari <strong>{selectedStructureDay}</strong>:
            </p>

            <div className="grid grid-cols-2 gap-2">
              {DAYS_OF_WEEK.filter(d => d !== selectedStructureDay).map(day => {
                const isChecked = copyTargetDays.includes(day);
                return (
                  <label
                    key={day}
                    className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center gap-2 cursor-pointer transition-all ${
                      isChecked
                        ? "bg-indigo-50 border-indigo-300 text-indigo-700 dark:bg-indigo-950/40 dark:border-indigo-800 dark:text-indigo-300"
                        : "bg-slate-50 border-slate-200 text-slate-600 dark:bg-zinc-950 dark:border-zinc-800 dark:text-zinc-400"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setCopyTargetDays([...copyTargetDays, day]);
                        } else {
                          setCopyTargetDays(copyTargetDays.filter(d => d !== day));
                        }
                      }}
                      className="h-3.5 w-3.5 text-indigo-600 rounded cursor-pointer"
                    />
                    <span>{day}</span>
                  </label>
                );
              })}
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => {
                  const otherActiveDays = (localSettings?.activeDays || []).filter(d => d !== selectedStructureDay);
                  setCopyTargetDays(otherActiveDays);
                }}
                className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                Pilih Semua Hari Aktif
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => { setShowCopyModal(false); setCopyTargetDays([]); }}
                  className="px-3 py-1.5 text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => handleCopyStructureToDays(copyTargetDays)}
                  className="px-3.5 py-1.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer"
                >
                  Terapkan Salinan
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PREVIEW & DIFF MODAL BEFORE SAVING */}
      {showPreviewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in">
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-3xl shadow-2xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            
            {/* Modal Header */}
            <div className="p-5 border-b border-slate-100 dark:border-zinc-800 flex items-center justify-between bg-slate-50/50 dark:bg-zinc-900/50">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 rounded-2xl">
                  <Eye className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 dark:text-white">Pratinjau & Perbandingan Perubahan</h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400">Tinjau perbandingan pengaturan sebelum disimpan secara permanen ke database.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowPreviewModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-zinc-200 rounded-xl"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto space-y-6 flex-1">
              
              {/* Diff Summary Badges */}
              <div className="space-y-3">
                <h4 className="text-xs font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">
                  Ringkasan Perubahan Konfigurasi
                </h4>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  {/* Hari Aktif Diff */}
                  <div className="p-3.5 bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-2xl space-y-1">
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Hari Aktif Sekolah</span>
                    <div className="flex items-center gap-2 font-medium">
                      <span className="text-slate-500 line-through">
                        {fetchedSettings?.activeDays?.join(", ") || "-"}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                      <span className="font-bold text-indigo-600 dark:text-indigo-400">
                        {localSettings?.activeDays?.join(", ") || "-"}
                      </span>
                    </div>
                  </div>

                  {/* Jam Sekolah Diff */}
                  <div className="p-3.5 bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-2xl space-y-1">
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Jam Masuk & Pulang</span>
                    <div className="flex items-center gap-2 font-medium">
                      <span className="text-slate-500 line-through">
                        {fetchedSettings?.schoolHours?.startTime || "07:00"} - {fetchedSettings?.schoolHours?.endTime || "14:00"}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                      <span className="font-bold text-indigo-600 dark:text-indigo-400">
                        {localSettings?.schoolHours?.startTime || "07:00"} - {localSettings?.schoolHours?.endTime || "14:00"}
                      </span>
                    </div>
                  </div>

                  {/* Durasi JP Diff */}
                  <div className="p-3.5 bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-2xl space-y-1">
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Durasi 1 JP</span>
                    <div className="flex items-center gap-2 font-medium">
                      <span className="text-slate-500 line-through">
                        {fetchedSettings?.lessonPeriod || 40} Menit
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                      <span className="font-bold text-indigo-600 dark:text-indigo-400">
                        {localSettings?.lessonPeriod || 40} Menit
                      </span>
                    </div>
                  </div>

                  {/* Kegiatan Rutin Diff */}
                  <div className="p-3.5 bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-2xl space-y-1">
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Kegiatan Rutin Terjadwal</span>
                    <div className="flex items-center gap-2 font-medium">
                      <span className="text-slate-500 line-through">
                        {fetchedSettings?.routineActivities?.length || 0} Kegiatan
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                      <span className="font-bold text-indigo-600 dark:text-indigo-400">
                        {localSettings?.routineActivities?.length || 0} Kegiatan
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Visual Schedule Diff Comparison */}
              <div className="space-y-3 pt-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">
                    Perbandingan Hasil Jadwal Harian ({selectedPreviewDay})
                  </h4>
                  <div className="flex gap-1">
                    {localSettings?.activeDays.map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setSelectedPreviewDay(d)}
                        className={`px-2.5 py-1 text-[10px] font-bold rounded-lg transition-all ${
                          selectedPreviewDay === d
                            ? "bg-indigo-600 text-white"
                            : "bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-400"
                        }`}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Before Timeline */}
                  <div className="p-4 bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 rounded-2xl space-y-2">
                    <span className="text-xs font-bold text-slate-500 flex items-center gap-1.5 pb-2 border-b border-slate-200 dark:border-zinc-800">
                      <Clock className="h-3.5 w-3.5" /> Jadwal Saat Ini (Sebelum)
                    </span>
                    <div className="space-y-1.5 max-h-[220px] overflow-y-auto pr-1">
                      {savedPreviewTimeline.map((b, i) => (
                        <div key={i} className="flex items-center justify-between p-2 bg-white dark:bg-zinc-900 border border-slate-100 dark:border-zinc-800 rounded-xl text-[11px]">
                          <span className="font-semibold text-slate-700 dark:text-zinc-300">{b.name}</span>
                          <span className="font-mono text-[10px] font-bold text-slate-500">{b.start} - {b.end}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* After Timeline */}
                  <div className="p-4 bg-indigo-50/40 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-900/40 rounded-2xl space-y-2">
                    <span className="text-xs font-bold text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5 pb-2 border-b border-indigo-100 dark:border-indigo-900/40">
                      <Sparkles className="h-3.5 w-3.5 text-indigo-600" /> Jadwal Baru (Sesudah)
                    </span>
                    <div className="space-y-1.5 max-h-[220px] overflow-y-auto pr-1">
                      {previewTimeline.map((b, i) => (
                        <div key={i} className="flex items-center justify-between p-2 bg-white dark:bg-zinc-900 border border-indigo-100 dark:border-indigo-900/40 rounded-xl text-[11px]">
                          <span className="font-bold text-indigo-950 dark:text-indigo-200">{b.name}</span>
                          <span className="font-mono text-[10px] font-bold text-indigo-600 dark:text-indigo-400">{b.start} - {b.end}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-slate-100 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-900/50 flex flex-col md:flex-row items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleResetLocalSettings}
                className="flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-rose-600 dark:text-zinc-400 dark:hover:text-rose-400 cursor-pointer"
              >
                <Undo2 className="h-3.5 w-3.5" /> Urungkan Perubahan (Reset)
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowPreviewModal(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 dark:text-zinc-300 hover:bg-slate-200/60 dark:hover:bg-zinc-800 rounded-xl cursor-pointer"
                >
                  Kembali Edit
                </button>

                <button
                  type="button"
                  onClick={handleSaveAllSettings}
                  disabled={isUpdating}
                  className="flex items-center gap-2 px-5 py-2 text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl shadow-md transition-all cursor-pointer disabled:opacity-50"
                >
                  {isUpdating ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  )}
                  Konfirmasi & Simpan Pengaturan
                </button>
              </div>
            </div>

          </div>
        </div>
      )}

    </div>
  );
}
