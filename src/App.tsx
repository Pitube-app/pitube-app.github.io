
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { Session } from '@supabase/supabase-js';
import { supabase } from './lib/supabase';
import { translations, type Lang } from './i18n';
type Channel = {
  id: string;
  name: string;
  handle: string;
  owner_id: string;
};

type Video = {
  id: string;
  title: string;
  description: string | null;
  video_url: string;
  storage_path: string | null;
  views_count: number;
  is_short: boolean;
  published_at: string;
  channel_id: string;
  channels?: { name: string; handle: string } | null;
};

const categories = ['الكل', 'رياضة', 'موسيقى', 'تكنولوجيا', 'أخبار', 'ترفيه'];

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [piUsername, setPiUsername] = useState(localStorage.getItem('piUsername') || '');
  const [videos, setVideos] = useState<Video[]>([]);
  const [channel, setChannel] = useState<Channel | null>(null);
  const [activeCategory, setActiveCategory] = useState('الكل');
  const [search, setSearch] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isShort, setIsShort] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [playing, setPlaying] = useState<Video | null>(null);
  const [page, setPage] = useState<'home' | 'create' | 'profile'>('home');
const [lang, setLang] = useState<Lang>(() =>
  (localStorage.getItem('pitube-lang') as Lang) || 'ar'
);
const t = translations[lang];

useEffect(() => {
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  document.documentElement.lang = lang;
  localStorage.setItem('pitube-lang', lang);
}, [lang]);

const toggleLang = () => setLang(lang === 'ar' ? 'en' : 'ar');
  useEffect(() => {
    if (window.Pi) {
      try {
        window.Pi.init({
          version: '2.0',
          sandbox: import.meta.env.VITE_PI_SANDBOX === 'true'
        });
      } catch (error) {
        console.error('Pi SDK init error', error);
      }
    }

    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    loadVideos();
  }, []);

  useEffect(() => {
    if (session?.user) loadMyChannel(session.user.id);
    else setChannel(null);
  }, [session]);

  async function loadVideos() {
    const { data, error } = await supabase
      .from('videos')
      .select('id,title,description,video_url,storage_path,views_count,is_short,published_at,channel_id,channels(name,handle)')
      .order('published_at', { ascending: false });
    if (error) {
      console.error(error);
      setMessage('تعذر تحميل الفيديوهات. تأكد من إعداد قاعدة البيانات وسياسات القراءة.');
      return;
    }
    setVideos((data || []) as unknown as Video[]);
  }

  async function loadMyChannel(userId: string) {
    const { data, error } = await supabase
      .from('channels')
      .select('id,name,handle,owner_id')
      .eq('owner_id', userId)
      .maybeSingle();
    if (error) console.error(error);
    setChannel(data as Channel | null);
  }

  async function submitEmailAuth(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const result = authMode === 'signup'
        ? await supabase.auth.signUp({ email, password })
        : await supabase.auth.signInWithPassword({ email, password });
      if (result.error) throw result.error;
      setMessage(authMode === 'signup'
        ? 'تم إنشاء الحساب. إذا كان تأكيد البريد مفعّلاً، افتح رسالة التأكيد.'
        : 'تم تسجيل الدخول بنجاح.');
      setPassword('');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'حدث خطأ أثناء تسجيل الدخول.');
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    const { error } = await supabase.auth.signOut();
    if (error) setMessage(error.message);
    else setMessage('تم تسجيل الخروج.');
  }

  async function loginWithPi() {
    if (!window.Pi) {
      setMessage('افتح PiTube داخل Pi Browser لتسجيل الدخول عبر Pi Network.');
      return;
    }
    setBusy(true);
    try {
      const auth = await window.Pi.authenticate(['username'], (payment) => {
        console.warn('Incomplete Pi payment:', payment);
      });
      const username = auth.user.username;
      setPiUsername(username);
      localStorage.setItem('piUsername', username);
      setMessage(`مرحباً بك @${username}. تم التعرف على حساب Pi.`);
      // ملاحظة: هذا التعرف لا ينشئ جلسة Supabase. رفع الملفات يتطلب تسجيل الدخول بالبريد
      // إلى أن نضيف خادماً يتحقق من Pi access token بشكل آمن.
    } catch (error) {
      console.error(error);
      setMessage('تعذر تسجيل الدخول عبر Pi Network.');
    } finally {
      setBusy(false);
    }
  }

  function logoutPi() {
    localStorage.removeItem('piUsername');
    setPiUsername('');
    setMessage('تم تسجيل الخروج من عرض حساب Pi.');
  }

  async function uploadVideo(event: FormEvent) {
    event.preventDefault();
    if (!session?.user) {
      setMessage('سجّل الدخول بالبريد الإلكتروني أولاً لرفع الفيديو.');
      return;
    }
    if (!channel) {
      setMessage('لم نعثر على قناتك. تأكد من تشغيل دالة إنشاء القناة التلقائية في Supabase.');
      return;
    }
    if (!selectedFile) {
      setMessage('اختر ملف فيديو أولاً.');
      return;
    }
    if (!selectedFile.type.startsWith('video/')) {
      setMessage('الملف المختار ليس ملف فيديو.');
      return;
    }
    if (selectedFile.size > 500 * 1024 * 1024) {
      setMessage('حجم الفيديو يتجاوز الحد الحالي البالغ 500 ميغابايت.');
      return;
    }

    setBusy(true);
    setMessage('جارٍ رفع الفيديو...');
    const safeName = selectedFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const path = `${session.user.id}/videos/${crypto.randomUUID()}-${safeName}`;

    try {
      const { error: storageError } = await supabase.storage
        .from('channel-media')
        .upload(path, selectedFile, {
          cacheControl: '3600',
          upsert: false,
          contentType: selectedFile.type
        });
      if (storageError) throw storageError;

      const { data: publicData } = supabase.storage.from('channel-media').getPublicUrl(path);
      const { error: insertError } = await supabase.from('videos').insert({
        channel_id: channel.id,
        title: title.trim(),
        description: description.trim(),
        video_url: publicData.publicUrl,
        storage_path: path,
        is_short: isShort
      });
      if (insertError) {
        await supabase.storage.from('channel-media').remove([path]);
        throw insertError;
      }

      setTitle('');
      setDescription('');
      setSelectedFile(null);
      const fileInput = document.getElementById('video-file') as HTMLInputElement | null;
      if (fileInput) fileInput.value = '';
      setMessage('تم نشر الفيديو بنجاح في PiTube.');
      await loadVideos();
      setPage('home');
    } catch (error) {
      console.error(error);
      setMessage('فشل: ' + (error instanceof Error ? error.message : JSON.stringify(error)));
    } finally {
      setBusy(false);
    }
  }

  async function deleteVideo(video: Video) {
    if (!session?.user || !window.confirm('هل تريد حذف هذا الفيديو نهائياً؟')) return;
    setBusy(true);
    try {
      const { error: rowError } = await supabase.from('videos').delete().eq('id', video.id);
      if (rowError) throw rowError;
      if (video.storage_path) {
        const { error: fileError } = await supabase.storage.from('channel-media').remove([video.storage_path]);
        if (fileError) console.warn('Storage file could not be removed:', fileError);
      }
      setMessage('تم حذف الفيديو.');
      await loadVideos();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'تعذر حذف الفيديو.');
    } finally {
      setBusy(false);
    }
  }

  const visibleVideos = useMemo(() => videos.filter((video) => {
    const matchesSearch = `${video.title} ${video.description || ''} ${video.channels?.name || ''}`
      .toLowerCase().includes(search.toLowerCase());
    const matchesCategory = activeCategory === 'الكل' || (video.description || '').includes(`#${activeCategory}`);
    return matchesSearch && matchesCategory;
  }), [videos, search, activeCategory]);

  return (
    <div className="app-shell">
      <header className="topbar">
  <button className="outline-btn" 
  onClick={toggleLang}>
  {t.langSwitch}
</button>
        <button className="brand" onClick={() => setPage('home')} aria-label="الرئيسية">
          <span className="brand-mark">▶</span><span>PiTube</span>
        </button>
        <div className="search-box">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="ابحث عن فيديو أو قناة..." />
          <span>⌕</span>
        </div>
        <div className="top-actions">
          {session ? <span className="user-chip">{session.user.email}</span> : null}
          <button className="outline-btn" onClick={loginWithPi} disabled={busy}>دخول Pi</button>
        </div>
      </header>

      <main>
        {message && <div className="notice"><span>{message}</span><button onClick={() => setMessage('')}>×</button></div>}

        {page === 'home' && <>
          <section className="welcome">
            <div>
              <p className="eyebrow">منصة الفيديو لمجتمع Pi</p>
              <h1>شاهد، شارك، واكتشف عالم PiTube</h1>
              <p>منصة لمشاركة الفيديوهات القصيرة والطويلة مع مجتمع Pi Network.</p>
              <button className="primary-btn" onClick={() => setPage('create')}>＋ ارفع فيديو</button>
            </div>
            <div className="welcome-icon">Pi<span>▶</span></div>
          </section>
          <div className="section-heading"><div><h2>اكتشف الفيديوهات</h2><p>أحدث ما نشره مجتمع PiTube</p></div><span className="count">{visibleVideos.length} فيديو</span></div>
          <nav className="categories">
            {categories.map((cat) => <button key={cat} className={activeCategory === cat ? 'active' : ''} onClick={() => setActiveCategory(cat)}>{cat}</button>)}
          </nav>
          {visibleVideos.length === 0 ? (
            <div className="empty-state"><div>▶</div><h3>لا توجد فيديوهات بعد</h3><p>كن أول من يشارك فيديو على PiTube.</p><button className="primary-btn" onClick={() => setPage('create')}>ارفع أول فيديو</button></div>
          ) : (
            <div className="video-grid">
              {visibleVideos.map((video) => (
                <article className="video-card" key={video.id}>
                  <button className="thumb" onClick={() => setPlaying(video)}>
                    <video src={video.video_url} preload="metadata" muted />
                    <span className="play-badge">▶</span>
                    {video.is_short && <span className="short-badge">SHORT</span>}
                  </button>
                  <div className="video-info">
                    <div className="avatar">{(video.channels?.name || 'P').slice(0, 1)}</div>
                    <div className="video-copy">
                      <h3 onClick={() => setPlaying(video)}>{video.title}</h3>
                      <p>{video.channels?.name || 'قناة PiTube'}</p>
                      <small>{Number(video.views_count || 0).toLocaleString('ar')} مشاهدة · {new Date(video.published_at).toLocaleDateString('ar')}</small>
                    </div>
                    {session?.user.id === channel?.owner_id && video.channel_id === channel?.id &&
                      <button className="delete-btn" onClick={() => deleteVideo(video)} title="حذف الفيديو">🗑</button>}
                  </div>
                </article>
              ))}
            </div>
          )}
        </>}

        {page === 'create' && <section className="panel form-panel">
          <button className="back-btn" onClick={() => setPage('home')}>→ العودة</button>
          <h1>رفع فيديو جديد</h1>
          <p className="muted">سيتم حفظ الفيديو في التخزين السحابي ليبقى متاحاً بعد تحديث الصفحة.</p>
          {!session && <div className="warning">يجب إنشاء حساب أو تسجيل الدخول بالبريد الإلكتروني قبل رفع الفيديو.</div>}
          <form onSubmit={uploadVideo} className="upload-form">
            <label>عنوان الفيديو<input required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="اكتب عنواناً واضحاً للفيديو" /></label>
            <label>الوصف<textarea rows={4} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="اكتب وصف الفيديو... ويمكن إضافة #رياضة أو #موسيقى" /></label>
            <label className="file-drop">اختر ملف الفيديو<input id="video-file" type="file" accept="video/*" required onChange={(e) => setSelectedFile(e.target.files?.[0] || null)} /><span>{selectedFile ? selectedFile.name : 'اضغط لاختيار فيديو من جهازك'}</span><small>الحد الحالي في الواجهة: 500 MB</small></label>
            <label className="check-row"><input type="checkbox" checked={isShort} onChange={(e) => setIsShort(e.target.checked)} /> هذا فيديو قصير (Short)</label>
            <button className="primary-btn full-btn" disabled={busy || !session}>{busy ? 'يرجى الانتظار...' : 'نشر الفيديو'}</button>
          </form>
        </section>}

        {page === 'profile' && <section className="panel profile-panel">
          <h1>حسابي وقناتي</h1>
          {session ? <>
            <p>البريد الإلكتروني: <b>{session.user.email}</b></p>
            <p>القناة: <b>{channel?.name || 'جارٍ تحميل القناة...'}</b></p>
            <p>المعرّف: <b>{channel?.handle || '—'}</b></p>
            <button className="outline-btn" onClick={logout}>تسجيل الخروج من البريد</button>
          </> : <AuthForm email={email} setEmail={setEmail} password={password} setPassword={setPassword} mode={authMode} setMode={setAuthMode} onSubmit={submitEmailAuth} busy={busy} />}
          <hr />
          <h3>حساب Pi Network</h3>
          {piUsername ? <p>مرحباً @<b>{piUsername}</b> <button className="text-btn" onClick={logoutPi}>تسجيل الخروج</button></p> : <button className="outline-btn" onClick={loginWithPi}>تسجيل الدخول عبر Pi</button>}
        </section>}
      </main>

      <nav className="bottom-nav">
        <button className={page === 'home' ? 'selected' : ''} onClick={() => setPage('home')}><span>⌂</span>الرئيسية</button>
        <button className={page === 'create' ? 'selected' : ''} onClick={() => setPage('create')}><span>＋</span>إنشاء</button>
        <button className={page === 'profile' ? 'selected' : ''} onClick={() => setPage('profile')}><span>♙</span>حسابي</button>
      </nav>

      {playing && <div className="modal" onClick={() => setPlaying(null)}>
        <div className="player-box" onClick={(e) => e.stopPropagation()}>
          <button className="close-player" onClick={() => setPlaying(null)}>×</button>
          <video src={playing.video_url} controls autoPlay playsInline />
          <h2>{playing.title}</h2>
          <p>{playing.description}</p>
        </div>
      </div>}
    </div>
  );
}

function AuthForm(props: {
  email: string; setEmail: (v: string) => void;
  password: string; setPassword: (v: string) => void;
  mode: 'login' | 'signup'; setMode: (v: 'login' | 'signup') => void;
  onSubmit: (e: FormEvent) => void; busy: boolean;
}) {
  return <form className="auth-form" onSubmit={props.onSubmit}>
    <h3>{props.mode === 'login' ? 'تسجيل الدخول بالبريد' : 'إنشاء حساب جديد'}</h3>
    <label>البريد الإلكتروني<input type="email" required value={props.email} onChange={(e) => props.setEmail(e.target.value)} /></label>
    <label>كلمة المرور<input type="password" minLength={6} required value={props.password} onChange={(e) => props.setPassword(e.target.value)} /></label>
    <button className="primary-btn full-btn" disabled={props.busy}>{props.mode === 'login' ? 'دخول' : 'إنشاء الحساب'}</button>
    <button type="button" className="text-btn" onClick={() => props.setMode(props.mode === 'login' ? 'signup' : 'login')}>
      {props.mode === 'login' ? 'ليس لديك حساب؟ أنشئ حساباً' : 'لديك حساب؟ سجل الدخول'}
    </button>
  </form>;
}
