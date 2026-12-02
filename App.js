```react
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { initializeApp } from 'firebase/app';
import {
  getAuth,
  signInWithCustomToken,
  signInAnonymously,
  onAuthStateChanged
} from 'firebase/auth';
import {
  getFirestore,
  collection,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  setDoc,
  onSnapshot
} from 'firebase/firestore';
import {
  Activity,
  Users,
  Archive,
  Plus,
  Search,
  Bell,
  LogOut,
  FileText,
  Pill,
  FlaskConical,
  Image as ImageIcon,
  ArrowRight,
  CheckCircle2,
  Clock,
  Trash2,
  Edit3,
  Save,
  X,
  Upload,
  ZoomIn,
  Stethoscope,
  AlertCircle,
  RefreshCw,
  UserCheck,
  BedDouble,
  ShieldAlert,
  ShieldCheck,
  Lock,
  Settings,
  ChevronLeft,
  Sliders,
  Eye,
  EyeOff
} from 'lucide-react';

// ============================================================================
// 1. تهيئة Firebase والاتصال السحابي (خارج المكون الرئيسي لضمان الاستقرار)
// ============================================================================
const firebaseConfig = JSON.parse(__firebase_config);
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const appId = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';

// ============================================================================
// 2. بيانات الدخول المعتمدة للشعبة الصدرية والمشرف
// ============================================================================
const DEPT_CREDENTIALS = {
  username: 'Pulmonology AUH',
  password: 'PULMONOLOGY 2027'
};

const ADMIN_CREDENTIALS = {
  username: 'Admin AUH',
  password: 'ADMIN 2027'
};

// الإعدادات الافتراضية لهيكلية الحقول (التي يتحكم بها المشرف فقط)
const DEFAULT_SCHEMA_CONFIG = {
  enableHistory: true,
  enableMedications: true,
  enableLabs: true,
  enableImaging: true,
  customNotice: 'يرجى توثيق الغازات الدموية (ABGs) وصور الصدر (CXR) بدقة مع التاريخ.',
  labPresets: ['CBC', 'CRP', 'ABGs', 'D-Dimer', 'Electrolytes', 'Renal / Liver', 'Procalcitonin', 'Troponin']
};

// ============================================================================
// 3. دوال مساعدة لمعالجة وضغط الصور الطبية (CXR / CT) لتناسب التخزين السحابي
// ============================================================================
const compressMedicalImage = (file, maxWidth = 1024, quality = 0.72) => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target.result;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;

        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        const compressedBase64 = canvas.toDataURL('image/jpeg', quality);
        resolve(compressedBase64);
      };
      img.onerror = (err) => reject(err);
    };
    reader.onerror = (err) => reject(err);
  });
};

// تنسيق التاريخ والوقت باللغة العربية
const formatDateTime = (timestamp) => {
  if (!timestamp) return 'الآن';
  const date = new Date(timestamp);
  return new Intl.DateTimeFormat('ar-SA', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(date);
};

// ============================================================================
// 4. المكون الرئيسي للتطبيق (Pulmonology AUH)
// ============================================================================
export default function App() {
  // حالة مصادقة Firebase الأساسية
  const [firebaseUser, setFirebaseUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);

  // حالة الجلسة والصلاحيات داخل التطبيق
  const [sessionRole, setSessionRole] = useState(null); // null | 'staff' | 'admin'
  const [doctorSignature, setDoctorSignature] = useState('');

  // حقول شاشة تسجيل الدخول
  const [loginMode, setLoginMode] = useState('staff'); // 'staff' | 'admin'
  const [usernameInput, setUsernameInput] = useState('Pulmonology AUH');
  const [passwordInput, setPasswordInput] = useState('');
  const [doctorNameInput, setDoctorNameInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState('');

  // بيانات المرضى والمزامنة الفورية
  const [patients, setPatients] = useState([]);
  const [loadingPatients, setLoadingPatients] = useState(true);
  const [activeTab, setActiveTab] = useState('current'); // 'current' | 'archived'
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPatientId, setSelectedPatientId] = useState(null);

  // إعدادات هيكلية الحقول السحابية (يتحكم بها المشرف فقط)
  const [schemaConfig, setSchemaConfig] = useState(DEFAULT_SCHEMA_CONFIG);
  const [showAdminPanel, setShowAdminPanel] = useState(false);

  // نظام التنبيهات الفورية (Real-time Notifications)
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [showNotifDropdown, setShowNotifDropdown] = useState(false);
  const [activeToast, setActiveToast] = useState(null);
  const isInitialLoadRef = useRef(true);

  // نوافذ منبثقة (Modals)
  const [showAddPatientModal, setShowAddPatientModal] = useState(false);
  const [confirmModal, setConfirmModal] = useState(null);
  const [lightboxImage, setLightboxImage] = useState(null);

  const isAdmin = sessionRole === 'admin';

  // --------------------------------------------------------------------------
  // تهيئة المصادقة السحابية لـ Firebase (Rule 3)
  // --------------------------------------------------------------------------
  useEffect(() => {
    const initAuth = async () => {
      try {
        if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
          await signInWithCustomToken(auth, __initial_auth_token);
        } else if (!auth.currentUser) {
          await signInAnonymously(auth);
        }
      } catch (err) {
        console.error('Firebase initial auth error:', err);
      }
    };
    initAuth();

    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
    });

    return () => unsubscribe();
  }, []);

  // --------------------------------------------------------------------------
  // الاستماع الفوري لقاعدة بيانات المرضى وإعدادات المشرف (Firestore Real-time Sync)
  // --------------------------------------------------------------------------
  useEffect(() => {
    if (!firebaseUser || !sessionRole) return;

    setLoadingPatients(true);
    isInitialLoadRef.current = true;

    // 1) الاستماع لقائمة المرضى (Rule 1)
    const patientsColRef = collection(db, 'artifacts', appId, 'public', 'data', 'patients');
    const unsubPatients = onSnapshot(
      patientsColRef,
      (snapshot) => {
        const fetchedPatients = [];
        snapshot.forEach((docSnap) => {
          fetchedPatients.push({ id: docSnap.id, ...docSnap.data() });
        });

        // ترتيب المرضى حسب آخر تحديث في الذاكرة (Rule 2)
        fetchedPatients.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

        // رصد التغييرات الفورية لإطلاق التنبيهات لجميع الأطباء
        if (!isInitialLoadRef.current) {
          snapshot.docChanges().forEach((change) => {
            const pData = change.doc.data();
            let alertTitle = '';
            let alertDesc = '';

            if (change.type === 'added') {
              alertTitle = `مريض جديد: ${pData.name}`;
              alertDesc = `أُضيف بواسطة ${pData.lastUpdatedBy || 'فريق الشعبة'}`;
            } else if (change.type === 'modified') {
              alertTitle = `تحديث ملف: ${pData.name}`;
              alertDesc = `${pData.lastAction || 'تم تحديث البيانات السريرية'} (${pData.lastUpdatedBy || 'طبيب'})`;
            }

            if (alertTitle) {
              const newNotif = {
                id: Date.now() + Math.random(),
                title: alertTitle,
                desc: alertDesc,
                time: Date.now(),
                patientId: change.doc.id
              };
              setNotifications((prev) => [newNotif, ...prev].slice(0, 25));
              setUnreadCount((c) => c + 1);
              setActiveToast(newNotif);
              setTimeout(() => {
                setActiveToast((curr) => (curr?.id === newNotif.id ? null : curr));
              }, 5500);
            }
          });
        } else {
          isInitialLoadRef.current = false;
        }

        setPatients(fetchedPatients);
        setLoadingPatients(false);
      },
      (error) => {
        console.error('Firestore patients onSnapshot error:', error);
        setLoadingPatients(false);
      }
    );

    // 2) الاستماع لإعدادات الحقول الخاصة بالمشرف (Rule 1)
    const configDocRef = doc(db, 'artifacts', appId, 'public', 'data', 'settings', 'schemaConfig');
    const unsubConfig = onSnapshot(
      configDocRef,
      (docSnap) => {
        if (docSnap.exists()) {
          setSchemaConfig({ ...DEFAULT_SCHEMA_CONFIG, ...docSnap.data() });
        }
      },
      (error) => {
        console.error('Firestore config onSnapshot error:', error);
      }
    );

    return () => {
      unsubPatients();
      unsubConfig();
    };
  }, [firebaseUser, sessionRole]);

  // --------------------------------------------------------------------------
  // معالجة تسجيل الدخول (حساب الشعبة الموحد أو حساب المشرف)
  // --------------------------------------------------------------------------
  const handleLoginSubmit = (e) => {
    e.preventDefault();
    setLoginError('');

    const cleanUser = usernameInput.trim();
    const cleanPass = passwordInput.trim();
    const cleanDocName = doctorNameInput.trim();

    if (loginMode === 'staff') {
      if (
        cleanUser.toLowerCase() === DEPT_CREDENTIALS.username.toLowerCase() &&
        cleanPass === DEPT_CREDENTIALS.password
      ) {
        setSessionRole('staff');
        setDoctorSignature(cleanDocName ? `د. ${cleanDocName}` : 'فريق Pulmonology AUH');
      } else {
        setLoginError('اسم المستخدم أو كلمة المرور غير صحيحة. تأكد من إدخال بيانات الشعبة الصدرية المعتمدة.');
      }
    } else {
      if (
        cleanUser.toLowerCase() === ADMIN_CREDENTIALS.username.toLowerCase() &&
        cleanPass === ADMIN_CREDENTIALS.password
      ) {
        setSessionRole('admin');
        setDoctorSignature(cleanDocName ? `المشرف: د. ${cleanDocName}` : 'مشرف النظام (Admin)');
      } else {
        setLoginError('بيانات دخول المشرف غير صحيحة.');
      }
    }
  };

  const switchLoginMode = (mode) => {
    setLoginMode(mode);
    setLoginError('');
    setPasswordInput('');
    if (mode === 'staff') {
      setUsernameInput(DEPT_CREDENTIALS.username);
    } else {
      setUsernameInput(ADMIN_CREDENTIALS.username);
    }
  };

  const handleLogout = () => {
    setSessionRole(null);
    setSelectedPatientId(null);
    setShowAdminPanel(false);
    setPasswordInput('');
    setNotifications([]);
    setUnreadCount(0);
  };

  // --------------------------------------------------------------------------
  // تصفية المرضى حسب التبويب والبحث
  // --------------------------------------------------------------------------
  const filteredPatients = useMemo(() => {
    return patients.filter((p) => {
      const matchesStatus = activeTab === 'current' ? p.status !== 'archived' : p.status === 'archived';
      if (!matchesStatus) return false;

      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        (p.name && p.name.toLowerCase().includes(q)) ||
        (p.bedNumber && p.bedNumber.toLowerCase().includes(q)) ||
        (p.diagnosis && p.diagnosis.toLowerCase().includes(q))
      );
    });
  }, [patients, activeTab, searchQuery]);

  const currentCount = useMemo(() => patients.filter((p) => p.status !== 'archived').length, [patients]);
  const archivedCount = useMemo(() => patients.filter((p) => p.status === 'archived').length, [patients]);

  const selectedPatient = useMemo(
    () => patients.find((p) => p.id === selectedPatientId) || null,
    [patients, selectedPatientId]
  );

  // --------------------------------------------------------------------------
  // شاشة التحميل الأولية
  // --------------------------------------------------------------------------
  if (!authReady) {
    return (
      <div dir="rtl" className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4 font-sans">
        <div className="w-16 h-16 border-4 border-sky-600 border-t-transparent rounded-full animate-spin mb-4"></div>
        <p className="text-slate-700 font-bold text-lg">جاري الاتصال بمنصة Pulmonology AUH السحابية...</p>
      </div>
    );
  }

  // --------------------------------------------------------------------------
  // 5. شاشة تسجيل الدخول المخصصة (Pulmonology AUH / Admin)
  // --------------------------------------------------------------------------
  if (!sessionRole) {
    return (
      <div dir="rtl" className="min-h-screen bg-gradient-to-br from-slate-100 via-sky-50 to-slate-200 flex items-center justify-center p-4 font-sans">
        <div className="max-w-md w-full bg-white rounded-3xl shadow-2xl border border-slate-100 overflow-hidden">
          {/* ترويسة الشعبة الصدرية */}
          <div className="bg-gradient-to-l from-sky-800 via-sky-700 to-cyan-600 p-7 text-white text-center relative">
            <div className="w-16 h-16 bg-white/15 backdrop-blur-md rounded-2xl flex items-center justify-center mx-auto mb-3 shadow-inner border border-white/20">
              <Stethoscope className="w-9 h-9 text-white" />
            </div>
            <h1 className="text-2xl font-extrabold tracking-wide" dir="ltr">
              Pulmonology AUH
            </h1>
            <p className="text-sky-100 text-sm mt-1">
              نظام المتابعة السريرية السحابي للشعبة الصدرية
            </p>
          </div>

          <div className="p-6 sm:p-8">
            {/* التبديل بين دخول الفريق الطبي ودخول المشرف */}
            <div className="grid grid-cols-2 bg-slate-100 p-1.5 rounded-xl mb-6">
              <button
                type="button"
                onClick={() => switchLoginMode('staff')}
                className={`py-2.5 text-xs sm:text-sm font-bold rounded-lg transition-all flex items-center justify-center gap-1.5 ${
                  loginMode === 'staff'
                    ? 'bg-white text-sky-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Users className="w-4 h-4" />
                <span>فريق الشعبة</span>
              </button>
              <button
                type="button"
                onClick={() => switchLoginMode('admin')}
                className={`py-2.5 text-xs sm:text-sm font-bold rounded-lg transition-all flex items-center justify-center gap-1.5 ${
                  loginMode === 'admin'
                    ? 'bg-white text-amber-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ShieldCheck className="w-4 h-4" />
                <span>دخول المشرف (Admin)</span>
              </button>
            </div>

            {loginError && (
              <div className="mb-4 p-3.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs sm:text-sm flex items-start gap-2">
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                <span>{loginError}</span>
              </div>
            )}

            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1">اسم المستخدم</label>
                <input
                  type="text"
                  required
                  dir="ltr"
                  value={usernameInput}
                  onChange={(e) => setUsernameInput(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:border-sky-500 focus:ring-2 focus:ring-sky-200 outline-none transition-all text-slate-800 font-semibold text-left bg-slate-50 focus:bg-white"
                />
              </div>

              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1">كلمة المرور</label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    dir="ltr"
                    placeholder="أدخل كلمة المرور"
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    className="w-full pl-11 pr-4 py-3 rounded-xl border border-slate-200 focus:border-sky-500 focus:ring-2 focus:ring-sky-200 outline-none transition-all text-slate-800 font-semibold text-left"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1">
                  اسم الطبيب المناوب <span className="text-slate-400 font-normal text-xs">(يظهر بجانب تعديلاتك)</span>
                </label>
                <input
                  type="text"
                  placeholder="مثال: محمد العلي"
                  value={doctorNameInput}
                  onChange={(e) => setDoctorNameInput(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-200 focus:border-sky-500 outline-none transition-all text-slate-800 text-sm"
                />
              </div>

              <button
                type="submit"
                className={`w-full py-3.5 text-white font-bold rounded-xl shadow-md transition-all flex items-center justify-center gap-2 active:scale-[0.99] ${
                  loginMode === 'admin'
                    ? 'bg-amber-600 hover:bg-amber-700 shadow-amber-600/20'
                    : 'bg-sky-600 hover:bg-sky-700 shadow-sky-600/20'
                }`}
              >
                <Lock className="w-4 h-4" />
                <span>
                  {loginMode === 'admin' ? 'دخول بصلاحيات المشرف' : 'دخول إلى Pulmonology AUH'}
                </span>
              </button>
            </form>

            {/* تلميح بصلاحيات الحساب */}
            <div className="mt-5 p-3 rounded-xl bg-slate-50 border border-slate-200/70 text-xs text-slate-500 leading-relaxed">
              {loginMode === 'staff' ? (
                <p>
                  <strong className="text-slate-700">حساب الفريق الطبي:</strong> يتيح إضافة المرضى وتحديث القصة المرضية والأدوية والتحاليل وصور الأشعة مع مزامنة فورية، بينما تبقى إعدادات الحقول وحذف السجلات محمية للمشرف فقط.
                </p>
              ) : (
                <p>
                  <strong className="text-amber-700">حساب المشرف (Admin):</strong> يمنحك تحكماً كاملاً في تفعيل/تعطيل حقول الملف الطبي، تخصيص اختصارات التحاليل، وحذف ملفات المرضى نهائياً.
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // --------------------------------------------------------------------------
  // 6. الواجهة الرئيسية للتطبيق بعد تسجيل الدخول
  // --------------------------------------------------------------------------
  return (
    <div dir="rtl" className="min-h-screen bg-slate-50 text-slate-800 font-sans pb-16">
      {/* شريط التنبيه الفوري المنبثق (Live Toast Notification) */}
      {activeToast && (
        <div
          onClick={() => {
            if (activeToast.patientId) setSelectedPatientId(activeToast.patientId);
            setActiveToast(null);
          }}
          className="fixed bottom-5 left-5 right-5 sm:right-auto sm:w-96 z-50 bg-slate-900 text-white p-4 rounded-2xl shadow-2xl border border-sky-500/40 flex items-start gap-3 cursor-pointer animate-bounce"
        >
          <div className="w-10 h-10 rounded-xl bg-sky-500/20 text-sky-400 flex items-center justify-center shrink-0 mt-0.5">
            <Activity className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-sky-400">تحديث سحابي فوري</span>
              <button
                onClick={(e) => { e.stopPropagation(); setActiveToast(null); }}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="font-bold text-sm truncate mt-0.5">{activeToast.title}</p>
            <p className="text-xs text-slate-300 truncate mt-0.5">{activeToast.desc}</p>
          </div>
        </div>
      )}

      {/* الشريط العلوي (Top Navigation Header) */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200 shadow-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          {/* الشعار واسم التطبيق Pulmonology AUH */}
          <div
            onClick={() => { setSelectedPatientId(null); setShowAdminPanel(false); }}
            className="flex items-center gap-3 cursor-pointer"
          >
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-sky-700 to-cyan-500 text-white flex items-center justify-center shadow-md shadow-sky-600/20">
              <Stethoscope className="w-6 h-6" />
            </div>
            <div>
              <h1 className="font-extrabold text-base sm:text-lg text-slate-900 leading-tight" dir="ltr">
                Pulmonology AUH
              </h1>
              <div className="flex items-center gap-1.5 text-xs text-emerald-600 font-semibold">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                <span>مزامنة لحظية نشطة</span>
              </div>
            </div>
          </div>

          {/* أدوات المستخدم والتنبيهات ولوحة المشرف */}
          <div className="flex items-center gap-2 sm:gap-2.5">
            {/* زر إعدادات الحقول (يظهر حصرياً للمشرف Admin) */}
            {isAdmin && (
              <button
                onClick={() => {
                  setShowAdminPanel(!showAdminPanel);
                  setSelectedPatientId(null);
                }}
                className={`px-3 py-2 rounded-xl font-bold text-xs sm:text-sm flex items-center gap-1.5 transition-all ${
                  showAdminPanel
                    ? 'bg-amber-600 text-white shadow-sm'
                    : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200'
                }`}
              >
                <Sliders className="w-4 h-4" />
                <span className="hidden sm:inline">إدارة الحقول والصلاحيات</span>
              </button>
            )}

            {/* جرس الإشعارات الفورية */}
            <div className="relative">
              <button
                onClick={() => {
                  setShowNotifDropdown(!showNotifDropdown);
                  setUnreadCount(0);
                }}
                className="p-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors relative"
                title="سجل التحديثات الفورية"
              >
                <Bell className="w-5 h-5" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-5 h-5 bg-rose-500 text-white text-[11px] font-bold rounded-full flex items-center justify-center shadow">
                    {unreadCount}
                  </span>
                )}
              </button>

              {showNotifDropdown && (
                <div className="absolute left-0 mt-2 w-80 sm:w-96 bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden z-40">
                  <div className="p-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                    <span className="font-bold text-sm text-slate-800">التحديثات الفورية للشعبة</span>
                    <button
                      onClick={() => setNotifications([])}
                      className="text-xs text-sky-600 hover:underline"
                    >
                      مسح الكل
                    </button>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                    {notifications.length === 0 ? (
                      <div className="p-6 text-center text-sm text-slate-400">
                        لا توجد تحديثات جديدة حالياً. أي تعديل يجريه أي طبيب سيظهر هنا فوراً.
                      </div>
                    ) : (
                      notifications.map((n) => (
                        <div
                          key={n.id}
                          onClick={() => {
                            if (n.patientId) setSelectedPatientId(n.patientId);
                            setShowNotifDropdown(false);
                          }}
                          className="p-3.5 hover:bg-sky-50/60 cursor-pointer transition-colors"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-sm text-slate-800">{n.title}</span>
                            <span className="text-[11px] text-slate-400">{formatDateTime(n.time)}</span>
                          </div>
                          <p className="text-xs text-slate-600 mt-1">{n.desc}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* شارة المستخدم الحالي */}
            <div
              className={`hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold ${
                isAdmin
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : 'bg-sky-50 text-sky-800 border-sky-100'
              }`}
            >
              {isAdmin ? <ShieldCheck className="w-4 h-4 text-amber-600" /> : <UserCheck className="w-4 h-4 text-sky-600" />}
              <span>{doctorSignature}</span>
            </div>

            {/* زر تسجيل الخروج */}
            <button
              onClick={handleLogout}
              className="p-2.5 sm:px-3.5 sm:py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs sm:text-sm flex items-center gap-1.5 transition-colors"
              title="تسجيل الخروج"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">خروج</span>
            </button>
          </div>
        </div>
      </header>

      {/* شريط تنبيهات المشرف العام للشعبة (إن وجد) */}
      {schemaConfig.customNotice && !showAdminPanel && (
        <div className="bg-sky-900 text-sky-50 text-xs sm:text-sm py-2 px-4 text-center font-medium">
          <span className="inline-flex items-center gap-1.5">
            <Activity className="w-4 h-4 text-sky-300 shrink-0" />
            <span>{schemaConfig.customNotice}</span>
          </span>
        </div>
      )}

      {/* المحتوى الرئيسي */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-6">
        {showAdminPanel && isAdmin ? (
          /* ================================================================
             لوحة تحكم المشرف (Admin Schema & Permissions Panel)
             ================================================================ */
          <AdminSettingsPanel
            schemaConfig={schemaConfig}
            onClose={() => setShowAdminPanel(false)}
          />
        ) : selectedPatient ? (
          /* ================================================================
             ملف المريض التفصيلي (الأقسام السريرية + الأرشفة)
             ================================================================ */
          <PatientDetailView
            patient={selectedPatient}
            doctorName={doctorSignature}
            isAdmin={isAdmin}
            schemaConfig={schemaConfig}
            onBack={() => setSelectedPatientId(null)}
            onOpenImage={(imgObj) => setLightboxImage(imgObj)}
            onRequestConfirm={(cfg) => setConfirmModal(cfg)}
          />
        ) : (
          /* ================================================================
             لوحة التحكم الرئيسية (قائمة المرضى الحاليين والمؤرشفين)
             ================================================================ */
          <div className="space-y-6">
            {/* شريط التبويبات + زر إضافة مريض */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-4 rounded-2xl shadow-xs border border-slate-200/80">
              <div className="flex bg-slate-100 p-1.5 rounded-xl w-full sm:w-auto">
                <button
                  onClick={() => setActiveTab('current')}
                  className={`flex-1 sm:flex-initial flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg font-bold text-sm transition-all ${
                    activeTab === 'current'
                      ? 'bg-white text-sky-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Users className="w-4 h-4" />
                  <span>المرضى الحاليون</span>
                  <span
                    className={`px-2 py-0.5 text-xs rounded-full ${
                      activeTab === 'current' ? 'bg-sky-100 text-sky-700' : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {currentCount}
                  </span>
                </button>

                <button
                  onClick={() => setActiveTab('archived')}
                  className={`flex-1 sm:flex-initial flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg font-bold text-sm transition-all ${
                    activeTab === 'archived'
                      ? 'bg-white text-amber-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Archive className="w-4 h-4" />
                  <span>المرضى المؤرشفون</span>
                  <span
                    className={`px-2 py-0.5 text-xs rounded-full ${
                      activeTab === 'archived' ? 'bg-amber-100 text-amber-800' : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {archivedCount}
                  </span>
                </button>
              </div>

              <button
                onClick={() => setShowAddPatientModal(true)}
                className="w-full sm:w-auto px-5 py-3 bg-sky-600 hover:bg-sky-700 active:scale-[0.98] text-white font-bold rounded-xl shadow-md shadow-sky-600/20 flex items-center justify-center gap-2 transition-all"
              >
                <Plus className="w-5 h-5" />
                <span>إضافة مريض جديد</span>
              </button>
            </div>

            {/* شريط البحث السريع */}
            <div className="relative">
              <Search className="w-5 h-5 text-slate-400 absolute right-4 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="ابحث باسم المريض، رقم السرير / الغرفة، أو التشخيص..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pr-12 pl-4 py-3.5 bg-white rounded-2xl border border-slate-200 focus:border-sky-500 focus:ring-2 focus:ring-sky-100 outline-none shadow-xs text-slate-800"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* قائمة بطاقات المرضى */}
            {loadingPatients ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="bg-white p-6 rounded-2xl border border-slate-200 animate-pulse space-y-3">
                    <div className="h-5 bg-slate-200 rounded w-1/2"></div>
                    <div className="h-4 bg-slate-100 rounded w-3/4"></div>
                    <div className="h-8 bg-slate-100 rounded w-full mt-4"></div>
                  </div>
                ))}
              </div>
            ) : filteredPatients.length === 0 ? (
              <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center max-w-lg mx-auto my-8">
                <div className="w-16 h-16 bg-slate-100 text-slate-400 rounded-2xl flex items-center justify-center mx-auto mb-4">
                  {activeTab === 'current' ? <Users className="w-8 h-8" /> : <Archive className="w-8 h-8" />}
                </div>
                <h3 className="text-lg font-bold text-slate-800">
                  {searchQuery
                    ? 'لا توجد نتائج مطابقة لبحثك'
                    : activeTab === 'current'
                    ? 'لا يوجد مرضى حاليون في القائمة'
                    : 'قسم المؤرشفين فارغ حالياً'}
                </h3>
                <p className="text-sm text-slate-500 mt-1.5">
                  {activeTab === 'current'
                    ? 'انقر على زر "إضافة مريض جديد" لبدء تسجيل الحالة ومتابعتها مع فريق الشعبة.'
                    : 'عند تخريج أي مريض من ملفه الشخصي سيتم نقله تلقائياً إلى هنا.'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredPatients.map((patient) => {
                  const medsCount = (patient.medications || []).length;
                  const labsCount = (patient.labs || []).length;
                  const imagesCount = (patient.images || []).length;

                  return (
                    <div
                      key={patient.id}
                      onClick={() => setSelectedPatientId(patient.id)}
                      className="group bg-white rounded-2xl border border-slate-200/90 hover:border-sky-400 p-5 shadow-xs hover:shadow-md transition-all cursor-pointer flex flex-col justify-between relative overflow-hidden"
                    >
                      <div
                        className={`absolute top-0 right-0 bottom-0 w-1.5 ${
                          patient.status === 'archived' ? 'bg-amber-400' : 'bg-sky-600'
                        }`}
                      />

                      <div>
                        <div className="flex items-start justify-between gap-2 mb-2">
                          <div>
                            <h3 className="font-bold text-lg text-slate-900 group-hover:text-sky-700 transition-colors">
                              {patient.name}
                            </h3>
                            <div className="flex items-center gap-2 text-xs text-slate-500 mt-1 flex-wrap">
                              {patient.age && <span>العمر: {patient.age} سنة</span>}
                              {patient.gender && (
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-medium">
                                  {patient.gender}
                                </span>
                              )}
                              {patient.bedNumber && (
                                <span className="inline-flex items-center gap-1 font-bold text-sky-700 bg-sky-50 px-2 py-0.5 rounded-md">
                                  <BedDouble className="w-3.5 h-3.5" />
                                  {patient.bedNumber}
                                </span>
                              )}
                            </div>
                          </div>

                          <span className="p-2 rounded-xl bg-slate-50 group-hover:bg-sky-50 text-slate-400 group-hover:text-sky-600 transition-colors">
                            <ChevronLeft className="w-5 h-5" />
                          </span>
                        </div>

                        <div className="mt-3 p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                          <span className="text-[11px] font-bold text-slate-400 block">التشخيص المبدئي:</span>
                          <p className="text-sm font-semibold text-slate-700 line-clamp-2 mt-0.5">
                            {patient.diagnosis || 'قيد التقييم السريري'}
                          </p>
                        </div>
                      </div>

                      <div className="mt-4 pt-3 border-t border-slate-100">
                        <div className="flex items-center gap-2 text-xs font-semibold text-slate-600 mb-2.5 flex-wrap">
                          <span className="flex items-center gap-1 bg-emerald-50 text-emerald-700 px-2 py-1 rounded-lg">
                            <Pill className="w-3.5 h-3.5" />
                            {medsCount} أدوية
                          </span>
                          <span className="flex items-center gap-1 bg-purple-50 text-purple-700 px-2 py-1 rounded-lg">
                            <FlaskConical className="w-3.5 h-3.5" />
                            {labsCount} تحاليل
                          </span>
                          <span className="flex items-center gap-1 bg-indigo-50 text-indigo-700 px-2 py-1 rounded-lg">
                            <ImageIcon className="w-3.5 h-3.5" />
                            {imagesCount} صور
                          </span>
                        </div>

                        <div className="flex items-center justify-between text-[11px] text-slate-400">
                          <span className="flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5" />
                            {formatDateTime(patient.updatedAt)}
                          </span>
                          <span className="truncate max-w-[150px]">{patient.lastUpdatedBy || ''}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </main>

      {/* نافذة إضافة مريض جديد */}
      {showAddPatientModal && (
        <AddPatientModal
          doctorName={doctorSignature}
          onClose={() => setShowAddPatientModal(false)}
          onCreated={(newId) => {
            setShowAddPatientModal(false);
            setActiveTab('current');
            setSelectedPatientId(newId);
          }}
        />
      )}

      {/* نافذة تكبير الصور الشعاعية (Lightbox Modal for CXR & CT) */}
      {lightboxImage && (
        <div
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-4xl w-full bg-slate-900 rounded-3xl border border-slate-700 overflow-hidden shadow-2xl flex flex-col max-h-[90vh]"
          >
            <div className="p-4 border-b border-slate-800 flex items-center justify-between text-white">
              <div className="flex items-center gap-2">
                <span className="px-3 py-1 rounded-lg bg-sky-600 text-xs font-bold" dir="ltr">
                  {lightboxImage.type}
                </span>
                <span className="text-sm text-slate-300">{formatDateTime(lightboxImage.date)}</span>
              </div>
              <button
                onClick={() => setLightboxImage(null)}
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-auto bg-black flex items-center justify-center p-2">
              <img
                src={lightboxImage.url}
                alt={lightboxImage.type}
                className="max-w-full max-h-[68vh] object-contain rounded-lg"
              />
            </div>

            {lightboxImage.notes && (
              <div className="p-4 bg-slate-900 border-t border-slate-800 text-slate-200 text-sm">
                <span className="font-bold text-sky-400 ml-2">قراءة الصورة / الملاحظات:</span>
                {lightboxImage.notes}
              </div>
            )}
          </div>
        </div>
      )}

      {/* نافذة التأكيد المخصصة */}
      {confirmModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl border border-slate-100">
            <h3 className="text-lg font-bold text-slate-900 mb-2">{confirmModal.title}</h3>
            <p className="text-sm text-slate-600 mb-6">{confirmModal.message}</p>
            <div className="flex items-center justify-end gap-2">
              <button
                onClick={() => setConfirmModal(null)}
                className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-sm"
              >
                إلغاء
              </button>
              <button
                onClick={() => {
                  confirmModal.onConfirm();
                  setConfirmModal(null);
                }}
                className={`px-4 py-2.5 rounded-xl text-white font-bold text-sm ${
                  confirmModal.type === 'danger'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-amber-600 hover:bg-amber-700'
                }`}
              >
                تأكيد
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 7. لوحة إدارة الحقول والصلاحيات (خاصة بالمشرف Admin فقط)
// ============================================================================
function AdminSettingsPanel({ schemaConfig, onClose }) {
  const [enableHistory, setEnableHistory] = useState(schemaConfig.enableHistory);
  const [enableMedications, setEnableMedications] = useState(schemaConfig.enableMedications);
  const [enableLabs, setEnableLabs] = useState(schemaConfig.enableLabs);
  const [enableImaging, setEnableImaging] = useState(schemaConfig.enableImaging);
  const [customNotice, setCustomNotice] = useState(schemaConfig.customNotice || '');
  const [presetsText, setPresetsText] = useState((schemaConfig.labPresets || []).join(', '));
  const [saving, setSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);

  const handleSaveConfig = async (e) => {
    e.preventDefault();
    setSaving(true);
    setSavedSuccess(false);

    try {
      const parsedPresets = presetsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const configDocRef = doc(db, 'artifacts', appId, 'public', 'data', 'settings', 'schemaConfig');
      await setDoc(configDocRef, {
        enableHistory,
        enableMedications,
        enableLabs,
        enableImaging,
        customNotice: customNotice.trim(),
        labPresets: parsedPresets.length > 0 ? parsedPresets : DEFAULT_SCHEMA_CONFIG.labPresets,
        updatedAt: Date.now()
      });
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 3000);
    } catch (err) {
      console.error('Error saving admin config:', err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto bg-white rounded-3xl shadow-md border border-amber-200 overflow-hidden">
      <div className="bg-amber-600 text-white px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="w-6 h-6" />
          <div>
            <h2 className="text-lg font-bold">لوحة تحكم المشرف (Admin Controls)</h2>
            <p className="text-xs text-amber-100">التحكم بهيكلية حقول الملف الطبي واختصارات الشعبة الصدرية</p>
          </div>
        </div>
        <button onClick={onClose} className="p-2 rounded-xl bg-white/15 hover:bg-white/25">
          <X className="w-5 h-5" />
        </button>
      </div>

      <form onSubmit={handleSaveConfig} className="p-6 space-y-6">
        <div>
          <h3 className="font-bold text-slate-800 text-sm mb-3">1. تفعيل أو إخفاء أقسام ملف المريض لجميع المستخدمين:</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              { label: 'حقل القصة المرضية (History)', state: enableHistory, setter: setEnableHistory },
              { label: 'حقل اللزوم الدوائي (Medications)', state: enableMedications, setter: setEnableMedications },
              { label: 'حقل التحاليل المخبرية (Labs)', state: enableLabs, setter: setEnableLabs },
              { label: 'حقل صور الصدر والطبقي (CXR & CT)', state: enableImaging, setter: setEnableImaging }
            ].map((item, idx) => (
              <label
                key={idx}
                className="flex items-center justify-between p-3.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer hover:border-amber-400"
              >
                <span className="font-semibold text-sm text-slate-700">{item.label}</span>
                <input
                  type="checkbox"
                  checked={item.state}
                  onChange={(e) => item.setter(e.target.checked)}
                  className="w-5 h-5 accent-amber-600 rounded"
                />
              </label>
            ))}
          </div>
        </div>

        <div>
          <label className="block font-bold text-slate-800 text-sm mb-1.5">
            2. اختصارات التحاليل السريعة (مفصولة بفاصلة إنجليزية ,)
          </label>
          <input
            type="text"
            dir="ltr"
            value={presetsText}
            onChange={(e) => setPresetsText(e.target.value)}
            className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:border-amber-500 outline-none text-sm font-semibold text-left"
          />
        </div>

        <div>
          <label className="block font-bold text-slate-800 text-sm mb-1.5">
            3. شريط التنبيه المثبت أعلى الشاشة لأطباء الشعبة
          </label>
          <input
            type="text"
            placeholder="اكتب تعليمات للشعبة الصدرية أو اتركه فارغاً لإخفائه..."
            value={customNotice}
            onChange={(e) => setCustomNotice(e.target.value)}
            className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:border-amber-500 outline-none text-sm"
          />
        </div>

        <div className="pt-2 flex items-center justify-between gap-3 border-t border-slate-100">
          {savedSuccess ? (
            <span className="text-emerald-600 font-bold text-sm flex items-center gap-1.5">
              <CheckCircle2 className="w-5 h-5" />
              <span>تم تطبيق التعديلات على جميع الأجهزة فوراً!</span>
            </span>
          ) : (
            <span className="text-xs text-slate-400">مستخدمو الفريق العاديون لا يمكنهم الوصول لهذه الصفحة.</span>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-sm"
            >
              إغلاق
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-sm shadow-md flex items-center gap-2"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'جاري الحفظ...' : 'حفظ الإعدادات'}</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

// ============================================================================
// 8. مكون نافذة إضافة مريض جديد (الاسم، العمر، الجنس، رقم السرير، التشخيص)
// ============================================================================
function AddPatientModal({ doctorName, onClose, onCreated }) {
  const [name, setName] = useState('');
  const [age, setAge] = useState('');
  const [gender, setGender] = useState('ذكر');
  const [bedNumber, setBedNumber] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [history, setHistory] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);

    try {
      const patientsColRef = collection(db, 'artifacts', appId, 'public', 'data', 'patients');
      const now = Date.now();
      const docRef = await addDoc(patientsColRef, {
        name: name.trim(),
        age: age.trim(),
        gender,
        bedNumber: bedNumber.trim(),
        diagnosis: diagnosis.trim(),
        medicalHistory: history.trim(),
        medications: [],
        labs: [],
        images: [],
        status: 'current',
        createdAt: now,
        updatedAt: now,
        lastUpdatedBy: doctorName,
        lastAction: 'إضافة مريض جديد للشعبة'
      });
      onCreated(docRef.id);
    } catch (err) {
      console.error('Error adding patient:', err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl max-w-lg w-full shadow-2xl border border-slate-100 overflow-hidden my-8">
        <div className="bg-sky-700 text-white px-6 py-4 flex items-center justify-between">
          <h2 className="text-lg font-bold flex items-center gap-2">
            <Plus className="w-5 h-5" />
            <span>إدخال مريض جديد - Pulmonology AUH</span>
          </h2>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/15">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label className="block text-sm font-bold text-slate-700 mb-1">اسم المريض *</label>
            <input
              type="text"
              required
              placeholder="الاسم الثلاثي أو الرمز التعريفي"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 focus:border-sky-500 outline-none"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-1">العمر</label>
              <input
                type="text"
                placeholder="مثال: 58"
                value={age}
                onChange={(e) => setAge(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:border-sky-500 outline-none"
              />
            </div>
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-1">الجنس</label>
              <select
                value={gender}
                onChange={(e) => setGender(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 focus:border-sky-500 outline-none bg-white"
              >
                <option value="ذكر">ذكر</option>
                <option value="أنثى">أنثى</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-1">السرير / الغرفة</label>
              <input
                type="text"
                placeholder="مثال: سرير 3"
                value={bedNumber}
                onChange={(e) => setBedNumber(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:border-sky-500 outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-bold text-slate-700 mb-1">التشخيص المبدئي / الشكاية</label>
            <input
              type="text"
              placeholder="مثال: COPD Exacerbation / Pneumonia / Pleural Effusion..."
              value={diagnosis}
              onChange={(e) => setDiagnosis(e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 focus:border-sky-500 outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-bold text-slate-700 mb-1">القصة المرضية المبدئية (اختياري)</label>
            <textarea
              rows={3}
              placeholder="الشكاية الرئيسية، السوابق التنفسية والتدخين، العلامات الحيوية والـ SpO2 عند القبول..."
              value={history}
              onChange={(e) => setHistory(e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 focus:border-sky-500 outline-none resize-none"
            />
          </div>

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-sm"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-sm shadow-md flex items-center gap-2 disabled:opacity-60"
            >
              {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              <span>حفظ وإضافة المريض</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ============================================================================
// 9. مكون ملف المريض التفصيلي (الأقسام السريرية + الأرشفة)
// ============================================================================
function PatientDetailView({
  patient,
  doctorName,
  isAdmin,
  schemaConfig,
  onBack,
  onOpenImage,
  onRequestConfirm
}) {
  // حالات تعديل القصة المرضية والتشخيص
  const [isEditingHistory, setIsEditingHistory] = useState(false);
  const [historyText, setHistoryText] = useState(patient.medicalHistory || '');
  const [diagnosisText, setDiagnosisText] = useState(patient.diagnosis || '');
  const [bedText, setBedText] = useState(patient.bedNumber || '');
  const [savingHistory, setSavingHistory] = useState(false);

  useEffect(() => {
    if (!isEditingHistory) {
      setHistoryText(patient.medicalHistory || '');
      setDiagnosisText(patient.diagnosis || '');
      setBedText(patient.bedNumber || '');
    }
  }, [patient.medicalHistory, patient.diagnosis, patient.bedNumber, isEditingHistory]);

  // حالات إضافة دواء جديد
  const [medName, setMedName] = useState('');
  const [medDose, setMedDose] = useState('');
  const [medRoute, setMedRoute] = useState('IV');
  const [medNote, setMedNote] = useState('');
  const [addingMed, setAddingMed] = useState(false);

  // حالات إضافة تحليل مخبري
  const [labName, setLabName] = useState('');
  const [labValue, setLabValue] = useState('');
  const [labNote, setLabNote] = useState('');
  const [addingLab, setAddingLab] = useState(false);

  // حالات إضافة صورة شعاعية (CXR / CT)
  const [imgType, setImgType] = useState('CXR (صورة صدر)');
  const [imgNotes, setImgNotes] = useState('');
  const [uploadingImg, setUploadingImg] = useState(false);
  const [imgError, setImgError] = useState('');
  const fileInputRef = useRef(null);

  const patientDocRef = doc(db, 'artifacts', appId, 'public', 'data', 'patients', patient.id);

  // 1) حفظ القصة المرضية
  const handleSaveHistory = async () => {
    setSavingHistory(true);
    try {
      await updateDoc(patientDocRef, {
        medicalHistory: historyText,
        diagnosis: diagnosisText,
        bedNumber: bedText,
        updatedAt: Date.now(),
        lastUpdatedBy: doctorName,
        lastAction: 'تحديث القصة المرضية والتشخيص'
      });
      setIsEditingHistory(false);
    } catch (err) {
      console.error('Save history error:', err);
    } finally {
      setSavingHistory(false);
    }
  };

  // 2) إضافة / حذف دواء
  const handleAddMedication = async (e) => {
    e.preventDefault();
    if (!medName.trim()) return;
    setAddingMed(true);

    try {
      const newMed = {
        id: Date.now().toString(),
        name: medName.trim(),
        dose: medDose.trim(),
        route: medRoute,
        note: medNote.trim(),
        addedAt: Date.now(),
        addedBy: doctorName
      };
      const updatedMeds = [newMed, ...(patient.medications || [])];
      await updateDoc(patientDocRef, {
        medications: updatedMeds,
        updatedAt: Date.now(),
        lastUpdatedBy: doctorName,
        lastAction: `إضافة دواء: ${newMed.name}`
      });
      setMedName('');
      setMedDose('');
      setMedNote('');
    } catch (err) {
      console.error('Add medication error:', err);
    } finally {
      setAddingMed(false);
    }
  };

  const handleRemoveMedication = async (medId, medTitle) => {
    try {
      const updatedMeds = (patient.medications || []).filter((m) => m.id !== medId);
      await updateDoc(patientDocRef, {
        medications: updatedMeds,
        updatedAt: Date.now(),
        lastUpdatedBy: doctorName,
        lastAction: `إيقاف دواء: ${medTitle}`
      });
    } catch (err) {
      console.error('Remove med error:', err);
    }
  };

  // 3) إضافة / حذف تحليل مخبري
  const handleAddLab = async (e) => {
    e.preventDefault();
    if (!labName.trim() || !labValue.trim()) return;
    setAddingLab(true);

    try {
      const newLab = {
        id: Date.now().toString(),
        name: labName.trim(),
        value: labValue.trim(),
        note: labNote.trim(),
        date: Date.now(),
        addedBy: doctorName
      };
      const updatedLabs = [newLab, ...(patient.labs || [])];
      await updateDoc(patientDocRef, {
        labs: updatedLabs,
        updatedAt: Date.now(),
        lastUpdatedBy: doctorName,
        lastAction: `إضافة تحليل: ${newLab.name}`
      });
      setLabName('');
      setLabValue('');
      setLabNote('');
    } catch (err) {
      console.error('Add lab error:', err);
    } finally {
      setAddingLab(false);
    }
  };

  const handleRemoveLab = async (labId) => {
    try {
      const updatedLabs = (patient.labs || []).filter((l) => l.id !== labId);
      await updateDoc(patientDocRef, {
        labs: updatedLabs,
        updatedAt: Date.now(),
        lastUpdatedBy: doctorName,
        lastAction: 'حذف نتيجة تحليل'
      });
    } catch (err) {
      console.error('Remove lab error:', err);
    }
  };

  // 4) رفع وضغط وحفظ صور الصدر (CXR) والطبقي المحوري (CT)
  const handleImageUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImgError('');
    setUploadingImg(true);

    try {
      const compressedDataUrl = await compressMedicalImage(file, 960, 0.7);
      if (compressedDataUrl.length > 780000) {
        throw new Error('حجم الصورة كبير جداً، يرجى اختيار صورة بدقة أقل.');
      }

      const newImage = {
        id: Date.now().toString(),
        type: imgType,
        url: compressedDataUrl,
        notes: imgNotes.trim(),
        date: Date.now(),
        addedBy: doctorName
      };

      const updatedImages = [newImage, ...(patient.images || [])];
      await updateDoc(patientDocRef, {
        images: updatedImages,
        updatedAt: Date.now(),
        lastUpdatedBy: doctorName,
        lastAction: `إرفاق صورة: ${imgType}`
      });

      setImgNotes('');
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      setImgError(err.message || 'حدث خطأ أثناء رفع الصورة.');
    } finally {
      setUploadingImg(false);
    }
  };

  const handleRemoveImage = async (imgId) => {
    try {
      const updatedImages = (patient.images || []).filter((img) => img.id !== imgId);
      await updateDoc(patientDocRef, {
        images: updatedImages,
        updatedAt: Date.now(),
        lastUpdatedBy: doctorName,
        lastAction: 'حذف صورة شعاعية'
      });
    } catch (err) {
      console.error('Remove image error:', err);
    }
  };

  // أرشفة المريض أو استعادته
  const handleToggleArchive = () => {
    const isCurrentlyArchived = patient.status === 'archived';
    onRequestConfirm({
      title: isCurrentlyArchived ? 'استعادة المريض لقائمة الحاليين' : 'تخريج وأرشفة المريض',
      message: isCurrentlyArchived
        ? `هل تريد إعادة المريض "${patient.name}" إلى قائمة المرضى الحاليين؟`
        : `هل تريد نقل المريض "${patient.name}" إلى قسم المؤرشفين؟ ستبقى جميع بياناته وصوره محفوظة.`,
      type: 'warning',
      onConfirm: async () => {
        await updateDoc(patientDocRef, {
          status: isCurrentlyArchived ? 'current' : 'archived',
          updatedAt: Date.now(),
          lastUpdatedBy: doctorName,
          lastAction: isCurrentlyArchived ? 'استعادة من الأرشيف' : 'تخريج ونقل للأرشيف'
        });
        onBack();
      }
    });
  };

  // الحذف النهائي (متاح للمشرف Admin فقط)
  const handleDeletePatientPermanently = () => {
    if (!isAdmin) return;
    onRequestConfirm({
      title: 'حذف ملف المريض نهائياً (صلاحية المشرف)',
      message: `تحذير: سيتم حذف ملف "${patient.name}" وجميع تحاليله وصوره نهائياً من قاعدة البيانات ولا يمكن التراجع.`,
      type: 'danger',
      onConfirm: async () => {
        await deleteDoc(patientDocRef);
        onBack();
      }
    });
  };

  const presets = schemaConfig.labPresets || DEFAULT_SCHEMA_CONFIG.labPresets;

  return (
    <div className="space-y-6">
      {/* شريط التنقل العلوي لملف المريض */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl shadow-xs border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            onClick={onBack}
            className="p-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors flex items-center gap-1 font-bold text-sm"
          >
            <ArrowRight className="w-5 h-5" />
            <span>العودة</span>
          </button>

          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-xl sm:text-2xl font-bold text-slate-900">{patient.name}</h2>
              {patient.status === 'archived' && (
                <span className="px-2.5 py-0.5 text-xs font-bold rounded-full bg-amber-100 text-amber-800">
                  مؤرشف (مُخرّج)
                </span>
              )}
            </div>
            <div className="flex items-center gap-3 text-xs sm:text-sm text-slate-500 mt-1 flex-wrap">
              {patient.age && <span>العمر: <strong>{patient.age}</strong> سنة</span>}
              {patient.gender && <span>({patient.gender})</span>}
              {patient.bedNumber && (
                <span className="text-sky-700 font-bold bg-sky-50 px-2 py-0.5 rounded-md">
                  {patient.bedNumber}
                </span>
              )}
              <span>آخر تحديث: {formatDateTime(patient.updatedAt)} ({patient.lastUpdatedBy})</span>
            </div>
          </div>
        </div>

        {/* أزرار الأرشفة والحذف (الحذف محمي للمشرف فقط) */}
        <div className="flex items-center gap-2 self-end sm:self-center">
          <button
            onClick={handleToggleArchive}
            className={`px-4 py-2.5 rounded-xl font-bold text-sm flex items-center gap-2 transition-colors ${
              patient.status === 'archived'
                ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200'
            }`}
          >
            <Archive className="w-4 h-4" />
            <span>{patient.status === 'archived' ? 'استعادة للحاليين' : 'نقل للأرشيف (تخريج)'}</span>
          </button>

          {isAdmin && (
            <button
              onClick={handleDeletePatientPermanently}
              className="p-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 transition-colors"
              title="حذف الملف نهائياً (متاح للمشرف فقط)"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* الشبكة الرئيسية للأقسام السريرية */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* ==================================================================
            القسم 1: القصة المرضية (History)
            ================================================================== */}
        {schemaConfig.enableHistory && (
          <section className="bg-white rounded-2xl shadow-xs border border-slate-200 overflow-hidden flex flex-col">
            <div className="px-5 py-4 bg-gradient-to-l from-sky-50 to-white border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-sky-100 text-sky-700 flex items-center justify-center">
                  <FileText className="w-5 h-5" />
                </div>
                <h3 className="font-bold text-base sm:text-lg text-slate-900">1. القصة المرضية والتقييم السريري</h3>
              </div>

              {!isEditingHistory ? (
                <button
                  onClick={() => setIsEditingHistory(true)}
                  className="px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold flex items-center gap-1.5 transition-colors"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>تعديل</span>
                </button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => {
                      setIsEditingHistory(false);
                      setHistoryText(patient.medicalHistory || '');
                      setDiagnosisText(patient.diagnosis || '');
                      setBedText(patient.bedNumber || '');
                    }}
                    className="px-3 py-1.5 rounded-xl bg-slate-100 text-slate-600 text-xs font-bold"
                  >
                    إلغاء
                  </button>
                  <button
                    onClick={handleSaveHistory}
                    disabled={savingHistory}
                    className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingHistory ? 'حفظ...' : 'حفظ'}</span>
                  </button>
                </div>
              )}
            </div>

            <div className="p-5 flex-1 space-y-4">
              {isEditingHistory ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-500 mb-1">التشخيص الرئيسي</label>
                      <input
                        type="text"
                        value={diagnosisText}
                        onChange={(e) => setDiagnosisText(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:border-sky-500 outline-none text-sm font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 mb-1">رقم السرير / الجناح</label>
                      <input
                        type="text"
                        value={bedText}
                        onChange={(e) => setBedText(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:border-sky-500 outline-none text-sm"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 mb-1">تفاصيل القصة المرضية والسوابق والفحص</label>
                    <textarea
                      rows={7}
                      value={historyText}
                      onChange={(e) => setHistoryText(e.target.value)}
                      placeholder="اكتب القصة المرضية بالتفصيل..."
                      className="w-full p-3.5 rounded-xl border border-slate-300 focus:border-sky-500 outline-none text-sm leading-relaxed"
                    />
                  </div>
                </>
              ) : (
                <>
                  <div className="p-3 rounded-xl bg-sky-50/70 border border-sky-100">
                    <span className="text-xs font-bold text-sky-700 block mb-0.5">التشخيص المعتمد:</span>
                    <p className="font-bold text-slate-900 text-sm">
                      {patient.diagnosis || 'لم يُحدد التشخيص بعد'}
                    </p>
                  </div>

                  <div>
                    <span className="text-xs font-bold text-slate-400 block mb-1.5">القصة المرضية والسوابق:</span>
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 text-sm text-slate-700 whitespace-pre-wrap leading-relaxed min-h-[140px]">
                      {patient.medicalHistory || 'لا توجد ملاحظات مسجلة في القصة المرضية بعد. انقر على "تعديل" لإضافتها.'}
                    </div>
                  </div>
                </>
              )}
            </div>
          </section>
        )}

        {/* ==================================================================
            القسم 2: اللزوم الدوائي (Medications)
            ================================================================== */}
        {schemaConfig.enableMedications && (
          <section className="bg-white rounded-2xl shadow-xs border border-slate-200 overflow-hidden flex flex-col">
            <div className="px-5 py-4 bg-gradient-to-l from-emerald-50 to-white border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
                  <Pill className="w-5 h-5" />
                </div>
                <h3 className="font-bold text-base sm:text-lg text-slate-900">2. اللزوم الدوائي والخطة العلاجية</h3>
              </div>
              <span className="text-xs font-bold bg-emerald-100 text-emerald-800 px-2.5 py-1 rounded-full">
                {(patient.medications || []).length} أدوية
              </span>
            </div>

            <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
              <form onSubmit={handleAddMedication} className="bg-slate-50 p-3.5 rounded-xl border border-slate-200/80 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    required
                    placeholder="اسم الدواء (مثال: Meropenem)"
                    value={medName}
                    onChange={(e) => setMedName(e.target.value)}
                    className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm focus:border-emerald-500 outline-none"
                  />
                  <select
                    value={medRoute}
                    onChange={(e) => setMedRoute(e.target.value)}
                    dir="ltr"
                    className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm font-bold text-slate-700 focus:border-emerald-500 outline-none"
                  >
                    <option value="IV">IV (وريدي)</option>
                    <option value="PO">PO (فموي)</option>
                    <option value="INH / Neb">INH / Neb (إرذاذ)</option>
                    <option value="SC">SC (تحت الجلد)</option>
                    <option value="IM">IM (عضلي)</option>
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="الجرعة والتكرار (مثال: 1g x 3)"
                    value={medDose}
                    onChange={(e) => setMedDose(e.target.value)}
                    className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm focus:border-emerald-500 outline-none"
                  />
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="ملاحظة (اختياري)"
                      value={medNote}
                      onChange={(e) => setMedNote(e.target.value)}
                      className="flex-1 px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm focus:border-emerald-500 outline-none min-w-0"
                    />
                    <button
                      type="submit"
                      disabled={addingMed}
                      className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm rounded-lg flex items-center gap-1 shrink-0 transition-colors"
                    >
                      <Plus className="w-4 h-4" />
                      <span>إضافة</span>
                    </button>
                  </div>
                </div>
              </form>

              <div className="space-y-2 max-h-[260px] overflow-y-auto pr-1">
                {(patient.medications || []).length === 0 ? (
                  <div className="text-center py-8 text-sm text-slate-400">
                    لم يتم تسجيل أي لزوم دوائي لهذا المريض بعد.
                  </div>
                ) : (
                  (patient.medications || []).map((med) => (
                    <div
                      key={med.id}
                      className="p-3 rounded-xl border border-slate-100 bg-white hover:border-emerald-200 shadow-2xs flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-slate-900 text-sm" dir="auto">{med.name}</span>
                          {med.route && (
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-bold text-xs" dir="ltr">
                              {med.route}
                            </span>
                          )}
                          {med.dose && (
                            <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 font-bold text-xs" dir="ltr">
                              {med.dose}
                            </span>
                          )}
                        </div>
                        {med.note && <p className="text-xs text-slate-600 mt-1">{med.note}</p>}
                        <span className="text-[10px] text-slate-400 block mt-1">
                          أضيف بواسطة {med.addedBy} • {formatDateTime(med.addedAt)}
                        </span>
                      </div>

                      <button
                        onClick={() => handleRemoveMedication(med.id, med.name)}
                        className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors shrink-0"
                        title="إيقاف / حذف الدواء"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>
        )}

        {/* ==================================================================
            القسم 3: التحاليل المخبرية (Labs)
            ================================================================== */}
        {schemaConfig.enableLabs && (
          <section className="bg-white rounded-2xl shadow-xs border border-slate-200 overflow-hidden flex flex-col">
            <div className="px-5 py-4 bg-gradient-to-l from-purple-50 to-white border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center">
                  <FlaskConical className="w-5 h-5" />
                </div>
                <h3 className="font-bold text-base sm:text-lg text-slate-900">3. التحاليل المخبرية</h3>
              </div>
              <span className="text-xs font-bold bg-purple-100 text-purple-800 px-2.5 py-1 rounded-full">
                {(patient.labs || []).length} نتائج
              </span>
            </div>

            <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
              <div>
                <div className="flex flex-wrap gap-1.5 mb-2.5">
                  {presets.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setLabName(preset)}
                      className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200/70 transition-colors"
                      dir="ltr"
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                <form onSubmit={handleAddLab} className="bg-slate-50 p-3.5 rounded-xl border border-slate-200/80 space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      required
                      placeholder="اسم التحليل (مثال: ABGs / CRP / WBC)"
                      value={labName}
                      onChange={(e) => setLabName(e.target.value)}
                      className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm focus:border-purple-500 outline-none"
                    />
                    <input
                      type="text"
                      required
                      placeholder="النتيجة (مثال: pH 7.31, pCO2 58)"
                      value={labValue}
                      onChange={(e) => setLabValue(e.target.value)}
                      className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm focus:border-purple-500 outline-none font-semibold"
                    />
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="ملاحظة سريرية (اختياري)"
                      value={labNote}
                      onChange={(e) => setLabNote(e.target.value)}
                      className="flex-1 px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm focus:border-purple-500 outline-none"
                    />
                    <button
                      type="submit"
                      disabled={addingLab}
                      className="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white font-bold text-sm rounded-lg flex items-center gap-1 shrink-0 transition-colors"
                    >
                      <Plus className="w-4 h-4" />
                      <span>إضافة</span>
                    </button>
                  </div>
                </form>
              </div>

              <div className="space-y-2 max-h-[260px] overflow-y-auto pr-1">
                {(patient.labs || []).length === 0 ? (
                  <div className="text-center py-8 text-sm text-slate-400">
                    لا توجد تحاليل مخبرية مسجلة حتى الآن.
                  </div>
                ) : (
                  (patient.labs || []).map((lab) => (
                    <div
                      key={lab.id}
                      className="p-3 rounded-xl border border-slate-100 bg-white hover:border-purple-200 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2.5 py-0.5 rounded-lg bg-purple-100 text-purple-800 font-bold text-xs" dir="ltr">
                            {lab.name}
                          </span>
                          <span className="font-bold text-slate-900 text-sm" dir="auto">
                            {lab.value}
                          </span>
                        </div>
                        {lab.note && <p className="text-xs text-slate-600 mt-1">{lab.note}</p>}
                        <span className="text-[10px] text-slate-400 block mt-1">
                          {formatDateTime(lab.date)} • بواسطة {lab.addedBy}
                        </span>
                      </div>

                      <button
                        onClick={() => handleRemoveLab(lab.id)}
                        className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors shrink-0"
                        title="حذف التحليل"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>
        )}

        {/* ==================================================================
            القسم 4: صور الصدر والطبقي المحوري (CXR & CT)
            ================================================================== */}
        {schemaConfig.enableImaging && (
          <section className="bg-white rounded-2xl shadow-xs border border-slate-200 overflow-hidden flex flex-col">
            <div className="px-5 py-4 bg-gradient-to-l from-indigo-50 to-white border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center">
                  <ImageIcon className="w-5 h-5" />
                </div>
                <h3 className="font-bold text-base sm:text-lg text-slate-900">4. صور الصدر والطبقي المحوري (CXR & CT)</h3>
              </div>
              <span className="text-xs font-bold bg-indigo-100 text-indigo-800 px-2.5 py-1 rounded-full">
                {(patient.images || []).length} صور
              </span>
            </div>

            <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200/80 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    value={imgType}
                    onChange={(e) => setImgType(e.target.value)}
                    className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm font-semibold text-slate-700 focus:border-indigo-500 outline-none"
                  >
                    <option value="CXR (صورة صدر)">CXR (صورة صدر بسيطة)</option>
                    <option value="Chest CT (طبقي صدر)">Chest CT (طبقي محوري للصدر)</option>
                    <option value="CTPA (طبقي شرياني رئوي)">CTPA (طبقي شرياني رئوي)</option>
                    <option value="Chest US / Echo">Chest US / إيكو</option>
                    <option value="أخرى">استقصاء شعاعي آخر</option>
                  </select>

                  <input
                    type="text"
                    placeholder="وصف / قراءة الصورة (مثال: انصباب جنب أيمن)"
                    value={imgNotes}
                    onChange={(e) => setImgNotes(e.target.value)}
                    className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm focus:border-indigo-500 outline-none"
                  />
                </div>

                <div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleImageUpload}
                    className="hidden"
                    id="medical-img-upload"
                  />
                  <label
                    htmlFor="medical-img-upload"
                    className={`w-full py-2.5 px-4 rounded-xl border-2 border-dashed border-indigo-300 bg-indigo-50/60 hover:bg-indigo-100/70 text-indigo-800 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                      uploadingImg ? 'opacity-60 pointer-events-none' : ''
                    }`}
                  >
                    {uploadingImg ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>جاري ضغط ورفع الصورة سحابياً...</span>
                      </>
                    ) : (
                      <>
                        <Upload className="w-4 h-4" />
                        <span>اختر صورة أو التقطها بالكاميرا لإرفاقها</span>
                      </>
                    )}
                  </label>
                </div>

                {imgError && (
                  <p className="text-xs text-rose-600 font-semibold flex items-center gap-1">
                    <ShieldAlert className="w-4 h-4" />
                    <span>{imgError}</span>
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-[280px] overflow-y-auto pr-1">
                {(patient.images || []).length === 0 ? (
                  <div className="col-span-full text-center py-8 text-sm text-slate-400">
                    لم يتم إرفاق صور CXR أو CT لهذا المريض بعد.
                  </div>
                ) : (
                  (patient.images || []).map((img) => (
                    <div
                      key={img.id}
                      className="group relative rounded-xl border border-slate-200 bg-slate-900 overflow-hidden shadow-2xs"
                    >
                      <div
                        onClick={() => onOpenImage(img)}
                        className="aspect-square w-full overflow-hidden cursor-pointer relative"
                      >
                        <img
                          src={img.url}
                          alt={img.type}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-colors flex items-center justify-center">
                          <ZoomIn className="w-6 h-6 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                        </div>
                      </div>

                      <div className="p-2 bg-white">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[11px] font-bold text-indigo-700 truncate" dir="auto">
                            {img.type}
                          </span>
                          <button
                            onClick={() => handleRemoveImage(img.id)}
                            className="text-slate-400 hover:text-rose-600 p-0.5"
                            title="حذف الصورة"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        {img.notes && (
                          <p className="text-[11px] text-slate-600 truncate mt-0.5">{img.notes}</p>
                        )}
                        <span className="text-[9px] text-slate-400 block mt-0.5">
                          {formatDateTime(img.date)}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
```
