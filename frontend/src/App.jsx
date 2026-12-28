import { useCallback, useEffect, useMemo, useState } from 'react'
import axios from 'axios'
import {
  Activity, ArrowDownRight, ArrowRight, ArrowUpRight, BarChart3, BriefcaseBusiness,
  Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Clock3, Database,
  Download, FileClock, FileText, Gauge, Info, LayoutDashboard, LoaderCircle, LockKeyhole,
  LogOut, Menu, Search, Shield, ShieldAlert, ShieldCheck, Sparkles, Trash2, TrendingUp,
  UploadCloud, UserRound, Users, Wallet, X
} from 'lucide-react'
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend,
  Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis
} from 'recharts'

const api = axios.create({ baseURL: import.meta.env.VITE_API_URL || 'http://127.0.0.1:5000/api', timeout: 10000 })
api.interceptors.request.use(config => {
  const token = sessionStorage.getItem('creditwise_token')
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

const navigation = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'assessment', label: 'New assessment', icon: Sparkles },
  { id: 'history', label: 'Assessment history', icon: FileClock },
  { id: 'admin', label: 'Admin dashboard', icon: Users },
  { id: 'profile', label: 'Profile & security', icon: UserRound }
]

const formatNumber = (value, fractionDigits = 0) => new Intl.NumberFormat('en-US', {
  maximumFractionDigits: fractionDigits,
  minimumFractionDigits: fractionDigits
}).format(Number(value || 0))
const formatDate = value => value ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—'
const errorText = error => error.response?.data?.error || (error.code === 'ECONNABORTED' ? 'The API request timed out.' : 'Unable to reach the API. Start the Flask server and try again.')

function App() {
  const [page, setPage] = useState('overview')
  const [user, setUser] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem('creditwise_user') || 'null') }
    catch { return null }
  })
  const [authReady, setAuthReady] = useState(false)
  const [health, setHealth] = useState(null)
  const [info, setInfo] = useState(null)
  const [metrics, setMetrics] = useState(null)
  const [history, setHistory] = useState([])
  const [accountSummary, setAccountSummary] = useState(null)
  const [adminSummary, setAdminSummary] = useState(null)
  const [pageError, setPageError] = useState('')
  const [mobileMenu, setMobileMenu] = useState(false)
  const [result, setResult] = useState(null)

  const refresh = useCallback(async () => {
    try {
      const [healthResponse, infoResponse, historyResponse, summaryResponse] = await Promise.all([
        api.get('/health'), api.get('/model-info'), api.get('/history'), api.get('/summary')
      ])
      setHealth(healthResponse.data)
      setInfo(infoResponse.data)
      setHistory(historyResponse.data.items)
      setAccountSummary(summaryResponse.data)
      setMetrics(null)
      setPageError('')
    } catch (error) {
      setPageError(errorText(error))
      setHealth(null)
    }
  }, [])

  useEffect(() => {
    const token = sessionStorage.getItem('creditwise_token')
    if (!token) {
      setAuthReady(true)
      return
    }
    api.get('/auth/me')
      .then(response => {
        setUser(response.data.user)
        sessionStorage.setItem('creditwise_user', JSON.stringify(response.data.user))
      })
      .catch(() => {
        sessionStorage.removeItem('creditwise_token')
        sessionStorage.removeItem('creditwise_user')
        setUser(null)
      })
      .finally(() => setAuthReady(true))
  }, [])

  useEffect(() => {
    if (user) refresh()
  }, [user, refresh])

  useEffect(() => {
    if (user?.role === 'admin' && page === 'admin') {
      api.get('/admin/summary').then(response => setAdminSummary(response.data))
        .catch(error => setPageError(errorText(error)))
    }
  }, [user, page])

  const handleAuth = auth => {
    sessionStorage.setItem('creditwise_token', auth.token)
    sessionStorage.setItem('creditwise_user', JSON.stringify(auth.user))
    setUser(auth.user)
    setPage('overview')
  }
  const logout = () => {
    sessionStorage.removeItem('creditwise_token')
    sessionStorage.removeItem('creditwise_user')
    setUser(null)
    setHistory([])
    setResult(null)
    setPage('overview')
  }

  if (!authReady) return <div className="flex min-h-screen items-center justify-center bg-mist"><LoaderCircle className="animate-spin text-teal" /></div>
  if (!user) return <AuthPage onAuth={handleAuth} />

  const navigate = nextPage => {
    setPage(nextPage)
    setMobileMenu(false)
    if (nextPage !== 'assessment') setResult(null)
  }

  const activeLabel = navigation.find(item => item.id === page)?.label || 'Overview'
  return (
    <div className="min-h-screen bg-mist text-slate-800">
      <aside className={`fixed inset-y-0 left-0 z-30 flex w-[248px] flex-col border-r border-slate-100 bg-white px-5 py-6 transition-transform md:translate-x-0 ${mobileMenu ? 'translate-x-0' : '-translate-x-full'}`}>
        <button onClick={() => navigate('overview')} className="mb-9 flex items-center gap-3 text-left">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-navy text-white"><ShieldCheck size={23} /></span>
          <span><span className="display block text-[17px] font-extrabold tracking-tight text-navy">CREDITWISE<span className="text-teal"> AI</span></span><span className="text-[10px] font-semibold uppercase tracking-[.15em] text-slate-400">Risk intelligence</span></span>
        </button>
        <div className="mb-3 px-3 text-[10px] font-bold uppercase tracking-[.16em] text-slate-400">Workspace</div>
        <nav className="space-y-1">
          {navigation.filter(item => item.id !== 'admin' || user.role === 'admin').map(({ id, label, icon: Icon }) => (
            <button key={id} onClick={() => navigate(id)} className={`nav-item flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[13px] font-semibold ${page === id ? 'bg-[#eaf7f5] text-[#11857d]' : 'text-slate-500 hover:bg-slate-50 hover:text-navy'}`}>
              <Icon size={18} strokeWidth={2} />{label}
              {id === 'assessment' && <span className="ml-auto rounded-full bg-teal px-2 py-0.5 text-[9px] text-white">NEW</span>}
            </button>
          ))}
        </nav>
        <div className="mt-auto">
          <div className="mb-4 rounded-2xl bg-[#f3f8fa] p-4">
            <div className="mb-2 flex items-center gap-2 text-xs font-bold text-navy"><Database size={15} className="text-teal" />Model status</div>
            <div className={`mb-2 flex items-center gap-2 text-[11px] font-semibold ${info?.ready ? 'text-emerald-700' : 'text-amber-700'}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${info?.ready ? 'bg-emerald-500' : 'bg-amber-500'}`} />
              {info?.ready ? 'Trained and ready' : 'Training required'}
            </div>
            <p className="text-[10px] leading-4 text-slate-500">{info?.ready ? info.selected_model : 'Run the training script to enable predictions.'}</p>
          </div>
          <div className="flex items-center gap-3 border-t border-slate-100 pt-4">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#e6eef5] text-navy"><UserRound size={17} /></span>
            <div className="min-w-0 flex-1"><p className="truncate text-xs font-bold text-navy">{user.name}</p><p className="truncate text-[10px] text-slate-400">{user.role === 'admin' ? 'Administrator' : user.email}</p></div>
            <button onClick={logout} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-rose-600" aria-label="Sign out"><LogOut size={15} /></button>
          </div>
        </div>
      </aside>
      {mobileMenu && <button aria-label="Close menu" onClick={() => setMobileMenu(false)} className="fixed inset-0 z-20 bg-navy/30 md:hidden" />}

      <main className="min-h-screen md:ml-[248px]">
        <header className="sticky top-0 z-10 flex h-[68px] items-center justify-between border-b border-slate-100 bg-white/90 px-5 backdrop-blur md:px-9">
          <div className="flex items-center gap-3">
            <button className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 md:hidden" onClick={() => setMobileMenu(!mobileMenu)} aria-label="Toggle menu"><Menu size={19} /></button>
            <div><p className="text-[10px] font-medium text-slate-400">CREDITWISE AI <span className="px-1">/</span> <span className="text-slate-600">{activeLabel}</span></p><h1 className="display mt-0.5 text-[15px] font-bold text-navy">{activeLabel}</h1></div>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden items-center gap-2 rounded-full bg-slate-50 px-3 py-1.5 sm:flex"><span className={`h-1.5 w-1.5 rounded-full ${health?.status === 'ok' ? 'bg-emerald-500' : 'bg-rose-400'}`} /><span className="text-[10px] font-semibold text-slate-500">{health?.status === 'ok' ? 'API connected' : 'API offline'}</span></div>
            <button onClick={refresh} className="rounded-lg border border-slate-200 px-3 py-2 text-[11px] font-semibold text-slate-600 hover:bg-slate-50">Refresh data</button>
          </div>
        </header>
        <div className="mx-auto max-w-[1480px] px-5 py-7 md:px-9 md:py-9">
          {pageError && <div className="mb-6 flex items-start gap-3 rounded-xl border border-rose-100 bg-rose-50 px-4 py-3 text-sm text-rose-800"><Info size={17} className="mt-0.5 shrink-0" /><span>{pageError} Check that the backend is running at <code>127.0.0.1:5000</code>.</span></div>}
          {page === 'overview' && <Overview history={history} summary={accountSummary} info={info} metrics={metrics} navigate={navigate} />}
          {page === 'assessment' && <Assessment info={info} result={result} setResult={setResult} refresh={refresh} />}
          {page === 'history' && <HistoryPage refresh={refresh} />}
          {page === 'admin' && user.role === 'admin' && <AdminPage summary={adminSummary} />}
          {page === 'profile' && <ProfilePage user={user} onUpdated={updated => {
            setUser(updated)
            sessionStorage.setItem('creditwise_user', JSON.stringify(updated))
          }} />}
          <footer className="mt-10 flex flex-col gap-2 border-t border-slate-200/80 pt-5 text-[10px] text-slate-400 sm:flex-row sm:items-center sm:justify-between">
            <span>CREDITWISE AI · Local research prototype</span>
            <span className="flex items-center gap-1"><LockKeyhole size={11} /> Assessment support only — not a lending decision.</span>
          </footer>
        </div>
      </main>
    </div>
  )
}

function AuthPage({ onAuth }) {
  const [mode, setMode] = useState('login')
  const [form, setForm] = useState({ name: '', email: '', password: '' })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const submit = async event => {
    event.preventDefault()
    setError('')
    setLoading(true)
    try {
      const { data } = await api.post(mode === 'login' ? '/auth/login' : '/auth/register', form)
      onAuth(data)
    } catch (requestError) {
      setError(errorText(requestError))
    } finally {
      setLoading(false)
    }
  }
  const update = event => setForm(current => ({ ...current, [event.target.name]: event.target.value }))
  return <main className="flex min-h-screen items-center justify-center bg-[#f2f6fa] px-4 py-10">
    <div className="grid w-full max-w-4xl overflow-hidden rounded-3xl bg-white shadow-[0_24px_80px_rgba(20,48,74,.12)] md:grid-cols-[1.05fr_.95fr]">
      <section className="relative hidden flex-col justify-between overflow-hidden bg-navy p-10 text-white md:flex">
        <div><div className="flex items-center gap-3"><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal"><ShieldCheck size={24} /></span><span className="display text-xl font-extrabold">CREDITWISE <span className="text-teal-300">AI</span></span></div>
          <div className="mt-24 max-w-sm"><p className="text-[10px] font-bold uppercase tracking-[.2em] text-teal-200">Evidence-led risk intelligence</p><h1 className="display mt-4 text-3xl font-extrabold leading-tight">A more thoughtful view of credit risk.</h1><p className="mt-4 text-sm leading-6 text-slate-300">A private workspace for transparent assessments, financial analysis, and model reporting.</p></div>
        </div>
        <p className="text-[10px] leading-5 text-slate-400">Research prototype · Not a lending decision or credit bureau service</p>
        <div className="pointer-events-none absolute -bottom-24 -right-20 h-72 w-72 rounded-full border border-white/10" />
      </section>
      <section className="p-7 sm:p-10">
        <div className="mb-8 md:hidden"><span className="display text-lg font-extrabold text-navy">CREDITWISE <span className="text-teal">AI</span></span></div>
        <p className="text-[10px] font-bold uppercase tracking-[.18em] text-teal">{mode === 'login' ? 'Welcome back' : 'Create your workspace'}</p>
        <h2 className="display mt-2 text-2xl font-extrabold text-navy">{mode === 'login' ? 'Sign in to continue' : 'Set up your account'}</h2>
        <p className="mt-2 text-xs leading-5 text-slate-500">{mode === 'login' ? 'Your saved assessments are private to your account.' : 'Passwords are securely hashed. Your assessments are private to your account.'}</p>
        <form onSubmit={submit} className="mt-7 space-y-4">
          {mode === 'register' && <label className="block"><span className="label">Full name</span><input className="field text-sm" name="name" autoComplete="name" maxLength={100} required value={form.name} onChange={update} /></label>}
          <label className="block"><span className="label">Email address</span><input className="field text-sm" name="email" type="email" autoComplete="email" maxLength={254} required value={form.email} onChange={update} /></label>
          <label className="block"><span className="label">Password</span><input className="field text-sm" name="password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength={10} required value={form.password} onChange={update} /><span className="mt-1 block text-[10px] text-slate-400">At least 10 characters</span></label>
          {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-xs text-rose-700">{error}</p>}
          <button disabled={loading} className="flex w-full items-center justify-center gap-2 rounded-xl bg-navy px-4 py-3 text-sm font-bold text-white transition hover:bg-[#193957] disabled:opacity-60">{loading && <LoaderCircle size={15} className="animate-spin" />}{mode === 'login' ? 'Sign in securely' : 'Create account'}</button>
        </form>
        <p className="mt-6 text-center text-xs text-slate-500">{mode === 'login' ? 'New to CreditWise AI?' : 'Already have an account?'} <button onClick={() => { setError(''); setMode(mode === 'login' ? 'register' : 'login') }} className="font-bold text-teal hover:underline">{mode === 'login' ? 'Create an account' : 'Sign in'}</button></p>
      </section>
    </div>
  </main>
}

function PageIntro({ eyebrow, title, description, action }) {
  return <div className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
    <div><p className="mb-2 text-[10px] font-bold uppercase tracking-[.17em] text-teal">{eyebrow}</p><h2 className="display text-2xl font-extrabold tracking-tight text-navy md:text-[28px]">{title}</h2><p className="mt-2 max-w-2xl text-[13px] leading-6 text-slate-500">{description}</p></div>
    {action}
  </div>
}

function StatCard({ title, value, note, icon: Icon, tone = 'teal' }) {
  const tones = { teal: 'bg-[#e8f7f5] text-teal', blue: 'bg-[#edf3fa] text-[#42688f]', rose: 'bg-[#fff0ef] text-[#d66b66]', amber: 'bg-[#fff5e8] text-[#d39a43]' }
  return <div className="card p-5"><div className="flex items-start justify-between"><p className="text-[11px] font-semibold text-slate-500">{title}</p><span className={`flex h-9 w-9 items-center justify-center rounded-xl ${tones[tone]}`}><Icon size={17} /></span></div><p className="display mt-3 text-[27px] font-extrabold tracking-tight text-navy">{value}</p><p className="mt-1 text-[10px] text-slate-400">{note}</p></div>
}

function Overview({ history, summary, info, metrics, navigate }) {
  const goodCount = summary?.prediction_distribution?.Creditworthy || 0
  const assessmentCount = summary?.assessment_count || 0
  const highRisk = summary?.risk_distribution?.High || 0
  const distribution = [
    { name: 'Creditworthy', value: goodCount, color: '#159b91' },
    { name: 'Not creditworthy', value: summary?.prediction_distribution?.['Not Creditworthy'] || 0, color: '#e18a83' }
  ].filter(item => item.value > 0)
  const activity = [...history].slice(0, 5)
  const comparison = metrics ? Object.entries(metrics.metrics).map(([name, value]) => ({ name: name.replace(' ', '\n'), auc: +(value.roc_auc * 100).toFixed(1), f1: +(value.f1 * 100).toFixed(1) })) : []
  return <>
    <div className="mb-7 overflow-hidden rounded-2xl bg-navy px-6 py-7 text-white md:px-8 md:py-8">
      <div className="grid items-center gap-6 md:grid-cols-[1fr_auto]">
        <div className="max-w-2xl"><div className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[10px] font-semibold text-teal-200"><Sparkles size={12} /> DATA-DRIVEN RISK INTELLIGENCE</div>
          <h2 className="display text-2xl font-extrabold leading-tight md:text-[30px]">A clearer view of<br className="hidden sm:block" /> credit risk starts here.</h2>
          <p className="mt-3 max-w-lg text-[12px] leading-5 text-slate-300">Explore evidence-based credit risk assessments with a model trained on the public UCI German Credit dataset. Every score comes with context.</p>
          <button onClick={() => navigate('assessment')} className="mt-5 inline-flex items-center gap-2 rounded-lg bg-teal px-4 py-2.5 text-xs font-bold text-white transition hover:bg-teal/90">Start an assessment <ArrowRight size={15} /></button>
        </div>
        <div className="hidden h-36 w-36 items-center justify-center rounded-full border border-white/10 bg-white/5 md:flex"><div className="flex h-24 w-24 items-center justify-center rounded-full border border-teal/30 bg-teal/10"><Shield size={44} className="text-teal-300" /></div></div>
      </div>
    </div>
    <div className="mb-7 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard title="Total assessments" value={formatNumber(assessmentCount)} note="Saved in your account" icon={FileText} tone="blue" />
      <StatCard title="Creditworthy predictions" value={formatNumber(goodCount)} note={assessmentCount ? `${formatNumber(goodCount / assessmentCount * 100, 1)}% of assessments` : 'No assessments yet'} icon={ShieldCheck} />
      <StatCard title="High risk assessments" value={formatNumber(highRisk)} note="Based on model risk probability" icon={ShieldAlert} tone="rose" />
      <StatCard title="Selected model" value={info?.ready ? info.selected_model.replace(' ', '\n') : 'Not trained'} note={info?.ready ? `${info.dataset_rows} public dataset records` : 'Train model to get started'} icon={Gauge} tone="amber" />
    </div>
    <div className="mb-7 grid gap-5 xl:grid-cols-[1fr]">
      <section className="card p-5 md:p-6"><div className="mb-3"><h3 className="text-sm font-bold text-navy">Prediction distribution</h3><p className="mt-1 text-[10px] text-slate-400">From saved assessments in this workspace</p></div>
        {assessmentCount ? <div className="flex h-[210px] items-center"><ResponsiveContainer><PieChart><Pie data={distribution} dataKey="value" nameKey="name" innerRadius={55} outerRadius={78} paddingAngle={4}><Cell fill="#159b91" /><Cell fill="#e18a83" /></Pie><Tooltip /><Legend verticalAlign="bottom" height={28} wrapperStyle={{ fontSize: 10 }} /></PieChart></ResponsiveContainer><div className="mr-3 min-w-[75px] text-center"><p className="display text-2xl font-extrabold text-navy">{formatNumber(assessmentCount)}</p><p className="text-[9px] text-slate-400">assessments</p></div></div> : <EmptyState icon={Activity} text="Your prediction distribution will appear here as you assess applicants." />}
      </section>
    </div>
    <section className="card p-5 md:p-6">
      <div className="mb-4 flex items-center justify-between"><div><h3 className="text-sm font-bold text-navy">Recent activity</h3><p className="mt-1 text-[10px] text-slate-400">Latest saved assessments</p></div><button onClick={() => navigate('history')} className="text-[11px] font-bold text-teal">View history <ArrowRight size={13} className="ml-1 inline" /></button></div>
      {activity.length ? <div className="overflow-x-auto"><table className="w-full min-w-[600px] text-left"><thead><tr className="border-b border-slate-100 text-[9px] font-bold uppercase tracking-wider text-slate-400"><th className="pb-3">Applicant</th><th className="pb-3">Assessment result</th><th className="pb-3">Risk level</th><th className="pb-3">Risk probability</th><th className="pb-3 text-right">Date</th></tr></thead><tbody>{activity.map(item => <tr key={item.id} className="border-b border-slate-50 last:border-0"><td className="py-3 text-xs font-semibold text-navy">{item.applicant_name}</td><td className="py-3"><ResultBadge value={item.prediction} /></td><td className="py-3"><RiskBadge value={item.risk_level} /></td><td className="py-3 text-xs text-slate-600">{formatNumber(item.risk_probability * 100, 1)}%</td><td className="py-3 text-right text-[10px] text-slate-400">{formatDate(item.created_at)}</td></tr>)}</tbody></table></div> : <EmptyState icon={Clock3} text="No saved assessments yet. Run your first assessment to see activity." />}
    </section>
  </>
}

function EmptyState({ icon: Icon, text }) {
  return <div className="flex min-h-[175px] flex-col items-center justify-center px-6 text-center"><span className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-slate-50 text-slate-400"><Icon size={19} /></span><p className="max-w-xs text-[11px] leading-5 text-slate-400">{text}</p></div>
}

function ResultBadge({ value }) {
  const good = value === 'Creditworthy'
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[9px] font-bold ${good ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}><span className={`h-1.5 w-1.5 rounded-full ${good ? 'bg-emerald-500' : 'bg-rose-400'}`} />{value}</span>
}

function RiskBadge({ value }) {
  const tone = value === 'Low' ? 'bg-emerald-50 text-emerald-700' : value === 'Medium' ? 'bg-amber-50 text-amber-700' : 'bg-rose-50 text-rose-700'
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-[9px] font-bold ${tone}`}>{value}</span>
}

const initialForm = {
  applicant_name: '', age: '', annual_income: '', employment: 'A75',
  existing_debt: '', monthly_emi: '', monthly_expenses: '', savings: '',
  loan_amount: '', duration_months: '', annual_interest_rate: '8.5',
  payment_history: 'on_time', missed_payments: '0', previous_defaults: '0'
}

function estimateEmi(principal, annualRate, months) {
  const amount = Number(principal)
  const period = Number(months)
  const rate = Number(annualRate) / 1200
  if (!amount || !period || amount < 0 || period < 1 || !Number.isFinite(rate)) return 0
  if (!rate) return amount / period
  const factor = (1 + rate) ** period
  return amount * rate * factor / (factor - 1)
}

function Assessment({ info, result, setResult, refresh }) {
  const [form, setForm] = useState(initialForm)
  const [submissionKey, setSubmissionKey] = useState(() => crypto.randomUUID())
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const update = event => setForm(current => ({ ...current, [event.target.name]: event.target.value }))
  const suggestedEmi = estimateEmi(form.loan_amount, form.annual_interest_rate, form.duration_months)
  const monthlyIncome = Number(form.annual_income) / 12
  const projectedDti = monthlyIncome ? (Number(form.monthly_emi || 0) + suggestedEmi) / monthlyIncome : null
  const projectedRemaining = monthlyIncome - Number(form.monthly_expenses || 0) - Number(form.monthly_emi || 0) - suggestedEmi
  const submit = async event => {
    event.preventDefault()
    setError('')
    setLoading(true)
    try {
      const response = await api.post('/predict', {
        ...form, submission_key: submissionKey, age: Number(form.age), annual_income: Number(form.annual_income),
        existing_debt: Number(form.existing_debt), monthly_emi: Number(form.monthly_emi),
        monthly_expenses: Number(form.monthly_expenses), savings: Number(form.savings),
        annual_interest_rate: Number(form.annual_interest_rate), loan_amount: Number(form.loan_amount),
        duration_months: Number(form.duration_months), missed_payments: Number(form.missed_payments),
        previous_defaults: Number(form.previous_defaults)
      })
      setResult(response.data)
      setSubmissionKey(crypto.randomUUID())
      refresh()
    } catch (requestError) {
      setError(errorText(requestError))
    } finally { setLoading(false) }
  }
  const inputField = (label, name, props = {}) => <label className="block"><span className="label">{label}</span><input className="field text-[12px]" name={name} value={form[name]} onChange={update} {...props} /></label>
  const selectField = (label, name, options) => <label className="block"><span className="label">{label}</span><select className="field text-[12px]" name={name} value={form[name]} onChange={update}>{options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
  return <>
    <PageIntro eyebrow="Applicant profile" title="New credit assessment" description="Enter applicant information, review affordability calculations, and run a prediction using the trained model's supported inputs." />
    {!info?.ready && <div className="mb-5 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-[12px] text-amber-900"><Info size={17} className="mt-0.5 shrink-0" /><span>The trained model is not available yet. Assessment predictions will be enabled once you install the backend dependencies and run <code className="rounded bg-amber-100 px-1">python ml/train.py</code>.</span></div>}
    <div className="grid items-start gap-5 xl:grid-cols-[1.25fr_.75fr]">
      <form onSubmit={submit} className="card p-5 md:p-7">
        <div className="mb-5 flex items-center gap-3 border-b border-slate-100 pb-4"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#e9f7f5] text-teal"><Users size={17} /></span><div><h3 className="text-[13px] font-bold text-navy">Applicant information</h3><p className="mt-0.5 text-[10px] text-slate-400">Fields marked required must be provided</p></div></div>
        <div className="mb-3 text-[10px] font-bold uppercase tracking-wider text-slate-400">Applicant and credit history</div>
        <div className="grid gap-4 sm:grid-cols-2">
          {inputField('Applicant name (optional)', 'applicant_name', { placeholder: 'e.g. Alex Morgan', maxLength: 100 })}
          {inputField('Age · years *', 'age', { type: 'number', min: 18, max: 100, step: 1, placeholder: 'e.g. 34', required: true })}
          {inputField('Annual income · context only *', 'annual_income', { type: 'number', min: 0, step: 1, placeholder: 'e.g. 68000', required: true })}
          {selectField('Employment status *', 'employment', [
            { value: 'A71', label: 'Unemployed' }, { value: 'A72', label: 'Employed less than 1 year' },
            { value: 'A73', label: 'Employed 1–4 years' }, { value: 'A74', label: 'Employed 4–7 years' },
            { value: 'A75', label: 'Employed 7+ years' }
          ])}
          {inputField('Existing debt · context only *', 'existing_debt', { type: 'number', min: 0, step: 1, placeholder: 'e.g. 12000', required: true })}
          {inputField('Current monthly EMI *', 'monthly_emi', { type: 'number', min: 0, step: '0.01', placeholder: 'e.g. 450', required: true })}
          {inputField('Monthly living expenses *', 'monthly_expenses', { type: 'number', min: 0, step: '0.01', placeholder: 'e.g. 1800', required: true })}
          {inputField('Savings balance *', 'savings', { type: 'number', min: 0, step: '0.01', placeholder: 'e.g. 12000', required: true })}
          {inputField('Requested loan amount *', 'loan_amount', { type: 'number', min: 1, step: 1, placeholder: 'e.g. 15000', required: true })}
          {inputField('Loan duration · months *', 'duration_months', { type: 'number', min: 1, max: 600, step: 1, placeholder: 'e.g. 36', required: true })}
          {inputField('Annual interest rate assumption · % *', 'annual_interest_rate', { type: 'number', min: 0, max: 100, step: '0.01', required: true })}
          {selectField('Payment history *', 'payment_history', [
            { value: 'on_time', label: 'Payments made on time' },
            { value: 'occasional_delays', label: 'Occasional payment delays' },
            { value: 'frequent_delays', label: 'Frequent payment delays' },
            { value: 'previous_default', label: 'Previous default' }
          ])}
          {inputField('Missed payments *', 'missed_payments', { type: 'number', min: 0, max: 100, step: 1, placeholder: '0', required: true })}
          {inputField('Previous defaults *', 'previous_defaults', { type: 'number', min: 0, max: 100, step: 1, placeholder: '0', required: true })}
        </div>
        <div className="mt-5 rounded-xl border border-[#dfeeea] bg-[#f5fbf9] p-4">
          <div className="mb-3 flex items-center gap-2"><Wallet size={16} className="text-teal" /><div><p className="text-[11px] font-bold text-navy">Live loan simulator</p><p className="text-[9px] text-slate-500">Uses the entered interest rate as an assumption; recalculate by editing any loan field.</p></div></div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {[
              ['Estimated monthly EMI', suggestedEmi, 'amount'],
              ['Total repayment', suggestedEmi * Number(form.duration_months || 0), 'amount'],
              ['Total interest', suggestedEmi * Number(form.duration_months || 0) - Number(form.loan_amount || 0), 'amount'],
              ['Debt-to-income after loan', projectedDti, 'ratio'],
              ['Remaining monthly income', projectedRemaining, 'amount']
            ].map(([label, value, type]) => <div key={label} className="rounded-lg bg-white p-3"><p className="text-[9px] leading-4 text-slate-400">{label}</p><p className="mt-1 text-[12px] font-bold text-navy">{value === null ? '—' : type === 'ratio' ? `${formatNumber(value * 100, 1)}%` : formatNumber(value, 2)}</p></div>)}
          </div>
        </div>
        <div className="mt-4 flex items-start gap-2 rounded-lg bg-[#f4f8fa] p-3 text-[10px] leading-4 text-slate-500"><Info size={14} className="mt-0.5 shrink-0 text-teal" /><span>Income, existing debt, EMI, expenses, savings and the interest assumption are user-provided context and not model inputs. Payment history maps to the research dataset's credit-history categories. Financial ratios are calculations, not external verification.</span></div>
        <DocumentUploader form={form} onExtracted={values => setForm(current => ({ ...current, ...values }))} />
        {error && <div className="mt-4 rounded-lg bg-rose-50 p-3 text-xs text-rose-700">{error}</div>}
        <button disabled={loading || !info?.ready} className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-navy px-5 py-3 text-xs font-bold text-white transition hover:bg-[#193957] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto">
          {loading ? <><LoaderCircle size={15} className="animate-spin" /> Assessing profile…</> : <><Sparkles size={15} /> Generate assessment</>}
        </button>
      </form>
      <div className="space-y-5">
        {result ? <ResultPanel result={result} /> : <div className="card p-6"><div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-[#e9f7f5] text-teal"><ShieldCheck size={22} /></div><h3 className="display text-base font-extrabold text-navy">Your assessment, explained</h3><p className="mt-2 text-[11px] leading-5 text-slate-500">Submit an applicant profile to see the model's actual probability, risk category, and relevant context.</p><div className="mt-5 space-y-3">{['Trained machine-learning model', 'Holdout-set feature importance', 'Saved assessment history'].map(text => <div key={text} className="flex items-center gap-2 text-[11px] text-slate-600"><CheckCircle2 size={15} className="text-teal" />{text}</div>)}</div></div>}
        <div className="rounded-xl border border-slate-200 bg-white/70 p-4"><p className="flex items-center gap-2 text-[11px] font-bold text-navy"><Info size={14} className="text-slate-400" /> Important distinction</p><p className="mt-2 text-[10px] leading-5 text-slate-500">This prototype estimates statistical risk from a historical research dataset. It is not a loan approval decision, credit bureau report, or financial advice.</p></div>
      </div>
    </div>
  </>
}

function ResultPanel({ result }) {
  const riskWidth = `${Math.max(0, Math.min(100, result.risk_probability * 100))}%`
  return <div className="card overflow-hidden">
    <div className={`p-5 ${result.prediction === 'Creditworthy' ? 'bg-[#eef9f6]' : 'bg-[#fff4f2]'}`}>
      <div className="flex items-center justify-between"><span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Assessment result</span><RiskBadge value={result.risk_level} /></div>
      <h3 className="display mt-3 text-xl font-extrabold text-navy">{result.prediction}</h3>
      <p className="mt-1 text-[10px] text-slate-500">Model-estimated probability of bad credit</p>
      <div className="mt-4 flex items-end justify-between"><span className="display text-3xl font-extrabold text-navy">{formatNumber(result.risk_probability * 100, 1)}%</span><span className="mb-1 text-[10px] text-slate-500">{result.model_name}</span></div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white"><div className={`h-full rounded-full ${result.risk_level === 'Low' ? 'bg-teal' : result.risk_level === 'Medium' ? 'bg-amber-400' : 'bg-rose-400'}`} style={{ width: riskWidth }} /></div>
      <button onClick={() => downloadReport(result.id)} className="mt-4 inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[10px] font-bold text-navy hover:border-teal hover:text-teal"><Download size={13} /> Download PDF report</button>
    </div>
    <div className="p-5">
      <div className="mb-4 flex items-center gap-2"><Sparkles size={15} className="text-teal" /><h4 className="text-xs font-bold text-navy">Assessment context</h4></div>
      <div className="mb-4 text-[10px] leading-4 text-slate-500">{result.explanation.method}</div>
      {result.explanation.positive_indicators.length > 0 && <div className="mb-3 space-y-2">{result.explanation.positive_indicators.map((item, index) => <p key={index} className="flex gap-2 text-[10px] leading-4 text-emerald-800"><Check size={13} className="mt-0.5 shrink-0" />{item}</p>)}</div>}
      {result.explanation.risk_factors.length > 0 && <div className="space-y-2">{result.explanation.risk_factors.map((item, index) => <p key={index} className="flex gap-2 text-[10px] leading-4 text-amber-800"><Info size={13} className="mt-0.5 shrink-0" />{item}</p>)}</div>}
      {result.analysis && <div className="mt-4 border-t border-slate-100 pt-3">
        <p className="mb-2 text-[10px] font-bold text-slate-600">Financial analysis · user-provided amounts</p>
        <div className="grid grid-cols-2 gap-2">{[
          ['Debt-to-income', result.analysis.debt_to_income_ratio],
          ['EMI / available income', result.analysis.emi_affordability_ratio],
          ['Proposed monthly EMI', result.analysis.proposed_monthly_emi],
          ['Income remaining', result.analysis.remaining_monthly_income],
          ['Total repayment', result.analysis.total_repayment],
          ['Total interest', result.analysis.total_interest],
          ['Savings reserve', result.analysis.savings_months_of_expenses == null ? null : `${formatNumber(result.analysis.savings_months_of_expenses, 1)} months`]
        ].map(([label, value]) => <div key={label} className="rounded-lg bg-slate-50 p-2"><p className="text-[8px] text-slate-400">{label}</p><p className="mt-1 text-[10px] font-bold text-navy">{value === null || value === undefined ? '—' : typeof value === 'string' ? value : label.toLowerCase().includes('ratio') || label === 'Debt-to-income' || label.startsWith('EMI /') ? `${formatNumber(value * 100, 1)}%` : formatNumber(value, 2)}</p></div>)}</div>
        <p className={`mt-3 rounded-lg px-3 py-2 text-[9px] font-semibold ${result.analysis.affordable ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}>Calculated affordability: {result.analysis.affordable ? 'within the entered budget' : 'exceeds the entered budget or 40% DTI guide'}. This is arithmetic guidance, not the model prediction.</p>
      </div>}
      <div className="mt-4 border-t border-slate-100 pt-3">
        <p className="mb-2 text-[10px] font-bold text-slate-600">Per-assessment SHAP contributions</p>
        {result.explanation.important_factors.slice(0, 5).map(item => <div key={item.feature} className="mb-2"><div className="mb-1 flex justify-between text-[9px] text-slate-500"><span>{item.feature.replace('numeric__', '').replace('categorical__', '').replaceAll('_', ' ')}</span><span>{item.contribution > 0 ? '+' : ''}{formatNumber(item.contribution, 4)}</span></div><div className="h-1 rounded-full bg-slate-100"><div className={`h-full rounded-full ${item.contribution > 0 ? 'bg-rose-400' : 'bg-teal'}`} style={{ width: `${Math.min(100, Math.abs(item.contribution) * 100)}%` }} /></div></div>)}
      </div>
      <p className="mt-4 text-[9px] leading-4 text-slate-400">{result.disclaimer}</p>
    </div>
  </div>
}

async function downloadReport(id) {
  try {
    const response = await api.get(`/history/${id}/report`, { responseType: 'blob' })
    const url = URL.createObjectURL(response.data)
    const link = document.createElement('a')
    link.href = url
    link.download = `creditwise-assessment-${id}.pdf`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  } catch (error) {
    window.alert(errorText(error))
  }
}

function DocumentUploader({ form, onExtracted }) {
  const [documentType, setDocumentType] = useState('salary_slip')
  const [documentFile, setDocumentFile] = useState(null)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const [latest, setLatest] = useState(null)
  const [documents, setDocuments] = useState([])
  useEffect(() => {
    api.get('/documents')
      .then(response => setDocuments(response.data.items))
      .catch(requestError => setError(errorText(requestError)))
  }, [])
  const upload = async () => {
    if (!documentFile) {
      setError('Choose a PDF, PNG, or JPEG document first.')
      return
    }
    setError('')
    setUploading(true)
    try {
      const body = new FormData()
      body.append('document', documentFile)
      body.append('document_type', documentType)
      body.append('reference_values', JSON.stringify({
        annual_income: form.annual_income,
        monthly_emi: form.monthly_emi,
        monthly_expenses: form.monthly_expenses,
        savings: form.savings,
        existing_debt: form.existing_debt
      }))
      const { data } = await api.post('/documents', body, { timeout: 60000 })
      setLatest(data)
      setDocuments(current => [data, ...current])
    } catch (requestError) {
      setError(errorText(requestError))
    } finally {
      setUploading(false)
    }
  }
  const useValue = field => {
    const values = latest?.extracted_values || {}
    const value = values[field]
    if (value !== undefined) onExtracted({ [field]: String(value) })
  }
  const removeDocument = async id => {
    try {
      await api.delete(`/documents/${id}`)
      setDocuments(current => current.filter(document => document.id !== id))
      if (latest?.id === id) setLatest(null)
    } catch (requestError) {
      setError(errorText(requestError))
    }
  }
  return <section className="mt-5 rounded-xl border border-slate-200 p-4">
    <div className="mb-3 flex items-center gap-2"><UploadCloud size={16} className="text-teal" /><div><p className="text-[11px] font-bold text-navy">Document processing</p><p className="text-[9px] text-slate-500">OCR-extracted values remain unverified; compare them with user-provided inputs.</p></div></div>
    <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
      <div className="grid gap-2 sm:grid-cols-[150px_1fr]">
        <select className="field text-[11px]" value={documentType} onChange={event => setDocumentType(event.target.value)} aria-label="Document type"><option value="salary_slip">Salary slip</option><option value="bank_statement">Bank statement</option><option value="other">Other</option></select>
        <input className="field text-[11px]" type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" onChange={event => setDocumentFile(event.target.files?.[0] || null)} />
      </div>
      <button type="button" disabled={uploading} onClick={upload} className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#eaf7f5] px-4 py-2 text-[10px] font-bold text-teal disabled:opacity-50">{uploading ? <LoaderCircle size={13} className="animate-spin" /> : <UploadCloud size={13} />}{uploading ? 'Processing…' : 'Upload & extract'}</button>
    </div>
    {error && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-2 text-[10px] text-rose-700">{error}</p>}
    {latest && <div className="mt-4 rounded-lg bg-slate-50 p-3">
      <p className="text-[10px] font-bold text-navy">{latest.original_name} · OCR extraction</p>
      <p className="mt-1 text-[9px] text-slate-500">{latest.source}</p>
      {latest.extracted_values && Object.keys(latest.extracted_values).length > 0
        ? <div className="mt-3 flex flex-wrap gap-2">{Object.entries(latest.extracted_values).map(([field, value]) => <button type="button" key={field} onClick={() => useValue(field === 'monthly_income' ? 'annual_income' : field)} className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[9px] text-slate-600 hover:border-teal"><span className="capitalize">{field.replaceAll('_', ' ')}</span>: {formatNumber(value, 2)} · Use value</button>)}</div>
        : <p className="mt-2 text-[9px] text-slate-500">No supported financial fields were found. The document is saved to your private document history.</p>}
      {latest.inconsistencies?.length > 0 && <div className="mt-3 space-y-1 rounded-md bg-amber-50 p-2 text-[9px] text-amber-800">{latest.inconsistencies.map(item => <p key={item.field}>Check {item.field.replaceAll('_', ' ')}: OCR {formatNumber(item.document_value, 2)} vs. provided {formatNumber(item.user_provided_value, 2)} ({item.difference_percent}% difference).</p>)}</div>}
    </div>}
    {documents.length > 0 && <div className="mt-3 border-t border-slate-100 pt-3"><p className="mb-2 text-[9px] font-bold text-slate-500">Private document history</p><div className="space-y-1">{documents.map(document => <div key={document.id} className="flex items-center justify-between gap-2 text-[9px] text-slate-500"><span className="truncate">{document.original_name} · {document.document_type.replaceAll('_', ' ')} · OCR-extracted</span><button type="button" onClick={() => removeDocument(document.id)} className="shrink-0 rounded px-2 py-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label={`Delete ${document.original_name}`}><X size={12} /></button></div>)}</div></div>}
  </section>
}

function ProfilePage({ user, onUpdated }) {
  const [form, setForm] = useState({ name: user.name, email: user.email, current_password: '', new_password: '' })
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const submit = async event => {
    event.preventDefault()
    setMessage('')
    setError('')
    setSaving(true)
    const payload = { name: form.name, email: form.email }
    if (form.new_password) {
      payload.current_password = form.current_password
      payload.new_password = form.new_password
    }
    try {
      const response = await api.patch('/auth/profile', payload)
      onUpdated(response.data.user)
      setForm(current => ({ ...current, current_password: '', new_password: '' }))
      setMessage('Profile updated successfully.')
    } catch (requestError) {
      setError(errorText(requestError))
    } finally {
      setSaving(false)
    }
  }
  return <>
    <PageIntro eyebrow="Account settings" title="Profile & security" description="Manage your account details. Assessments and uploaded documents are scoped to your account." />
    <form onSubmit={submit} className="card max-w-2xl p-6">
      <div className="mb-5 flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#eaf7f5] text-teal"><UserRound size={19} /></span><div><h3 className="text-sm font-bold text-navy">Profile details</h3><p className="text-[10px] text-slate-400">{user.role === 'admin' ? 'Administrator' : 'Analyst'} account</p></div></div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label><span className="label">Full name</span><input className="field text-sm" required maxLength={100} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} /></label>
        <label><span className="label">Email address</span><input className="field text-sm" type="email" required value={form.email} onChange={event => setForm({ ...form, email: event.target.value })} /></label>
      </div>
      <div className="my-6 border-t border-slate-100 pt-5"><h4 className="text-xs font-bold text-navy">Change password</h4><p className="mb-4 mt-1 text-[10px] text-slate-400">Leave both password fields blank to keep your current password.</p><div className="grid gap-4 sm:grid-cols-2">
        <label><span className="label">Current password</span><input className="field text-sm" type="password" autoComplete="current-password" value={form.current_password} onChange={event => setForm({ ...form, current_password: event.target.value })} /></label>
        <label><span className="label">New password</span><input className="field text-sm" type="password" minLength={10} autoComplete="new-password" value={form.new_password} onChange={event => setForm({ ...form, new_password: event.target.value })} /></label>
      </div></div>
      {message && <p role="status" className="mb-3 rounded-lg bg-emerald-50 p-3 text-xs text-emerald-800">{message}</p>}
      {error && <p role="alert" className="mb-3 rounded-lg bg-rose-50 p-3 text-xs text-rose-700">{error}</p>}
      <button disabled={saving} className="rounded-lg bg-navy px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50">{saving ? 'Saving…' : 'Save profile'}</button>
    </form>
  </>
}

function AdminPage({ summary }) {
  if (!summary) return <><PageIntro eyebrow="Operations" title="Admin dashboard" description="Live statistics across registered accounts and saved assessments." /><div className="card"><EmptyState icon={Users} text="Loading administrator data…" /></div></>
  const riskData = ['Low', 'Medium', 'High'].map(level => ({ name: level, assessments: summary.risk_distribution[level] || 0 }))
  return <>
    <PageIntro eyebrow="Operations" title="Admin dashboard" description="Live aggregate statistics from registered users and stored assessments. Individual applicant records are not shown here." />
    <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard title="Registered accounts" value={formatNumber(summary.user_count)} note="All account roles" icon={Users} tone="blue" />
      <StatCard title="Assessments" value={formatNumber(summary.assessment_count)} note="Persisted across accounts" icon={FileText} />
      <StatCard title="Mean estimated bad-credit risk" value={summary.mean_assessed_risk === null ? '—' : `${formatNumber(summary.mean_assessed_risk * 100, 1)}%`} note={`${formatNumber(summary.assessed_records)} saved assessments`} icon={Gauge} tone="amber" />
      <StatCard title="Selected model" value={summary.model_name || 'Not trained'} note="From current trained artifact" icon={Database} tone="rose" />
    </div>
    <div className="grid gap-5 xl:grid-cols-2">
      <section className="card p-5"><h3 className="text-sm font-bold text-navy">Risk distribution</h3><p className="mt-1 text-[10px] text-slate-400">Actual persisted assessments grouped by model risk band</p><div className="mt-4 h-[260px]"><ResponsiveContainer><BarChart data={riskData} margin={{ left: 0, right: 12, top: 8 }}><CartesianGrid stroke="#edf1f5" vertical={false} /><XAxis dataKey="name" tick={{ fontSize: 10 }} axisLine={false} tickLine={false} /><YAxis allowDecimals={false} tick={{ fontSize: 9 }} axisLine={false} tickLine={false} /><Tooltip /><Bar dataKey="assessments" fill="#159b91" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer></div></section>
      <section className="card p-5"><h3 className="text-sm font-bold text-navy">Monthly assessment activity</h3><p className="mt-1 text-[10px] text-slate-400">Aggregated from assessment timestamps</p>{summary.monthly_assessments.length ? <div className="mt-4 h-[260px]"><ResponsiveContainer><AreaChart data={summary.monthly_assessments}><CartesianGrid stroke="#edf1f5" vertical={false} /><XAxis dataKey="month" tick={{ fontSize: 9 }} axisLine={false} tickLine={false} /><YAxis allowDecimals={false} tick={{ fontSize: 9 }} axisLine={false} tickLine={false} /><Tooltip /><Area type="monotone" dataKey="count" stroke="#159b91" fill="#d9f0ec" /></AreaChart></ResponsiveContainer></div> : <EmptyState icon={Activity} text="Assessment trend will appear when records are available." />}</section>
    </div>
  </>
}

function Performance({ info, metrics }) {
  if (!metrics) return <><PageIntro eyebrow="Model transparency" title="Model performance" description="Metrics are calculated on the held-out portion of the public dataset after training." /><div className="card"><EmptyState icon={BarChart3} text="No model report available. From the backend directory, install requirements and run python ml/train.py to download the dataset, train the models, and generate real evaluation results." /></div></>
  const comparisons = Object.entries(metrics.metrics).map(([name, value]) => ({ name, ...value, accuracyPct: +(value.accuracy * 100).toFixed(1), precisionPct: +(value.precision * 100).toFixed(1), recallPct: +(value.recall * 100).toFixed(1), f1Pct: +(value.f1 * 100).toFixed(1), rocPct: +(value.roc_auc * 100).toFixed(1) }))
  const selected = metrics.metrics[metrics.selected_model]
  const matrix = selected.confusion_matrix
  const rocData = selected.roc_curve
  const rocComparison = comparisons.map(item => ({ name: item.name, AUC: item.rocPct }))
  const featureData = (info?.permutation_importance || metrics.permutation_importance).map(item => ({ name: item.feature.replaceAll('_', ' '), importance: +item.importance.toFixed(4) }))
  return <>
    <PageIntro eyebrow="Model transparency" title="Model performance" description="All values below are measured on a stratified, held-out test set—not sample or placeholder metrics." action={<span className="inline-flex items-center gap-2 rounded-lg bg-[#eaf7f5] px-3 py-2 text-[10px] font-bold text-teal"><Database size={14} />{metrics.dataset} · {formatNumber(metrics.test_rows)} test rows</span>} />
    <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {[['Accuracy', selected.accuracy, CheckCircle2], ['Precision', selected.precision, ArrowUpRight], ['Recall', selected.recall, ArrowDownRight], ['ROC-AUC', selected.roc_auc, TrendingUp]].map(([label, value, Icon]) => <div key={label} className="card p-4"><div className="flex items-center justify-between text-[10px] font-semibold text-slate-500">{label}<Icon size={15} className="text-teal" /></div><p className="display mt-2 text-2xl font-extrabold text-navy">{formatNumber(value * 100, 1)}%</p><p className="mt-1 text-[9px] text-slate-400">Selected model · {metrics.selected_model}</p></div>)}
    </div>
    <div className="mb-5 grid gap-5 xl:grid-cols-2">
      <section className="card p-5"><h3 className="text-sm font-bold text-navy">Algorithm comparison</h3><p className="mt-1 text-[10px] text-slate-400">Held-out test metrics, shown as percentages</p><div className="mt-4 h-[275px]"><ResponsiveContainer><BarChart data={comparisons} margin={{ top: 8, right: 10, left: -15, bottom: 4 }}><CartesianGrid stroke="#edf1f5" vertical={false} /><XAxis dataKey="name" tick={{ fontSize: 10, fill: '#75869a' }} axisLine={false} tickLine={false} /><YAxis domain={[0, 100]} tick={{ fontSize: 9, fill: '#9aa8b8' }} axisLine={false} tickLine={false} /><Tooltip formatter={value => `${value}%`} /><Legend wrapperStyle={{ fontSize: 10 }} /><Bar dataKey="accuracyPct" name="Accuracy" fill="#123653" radius={[4, 4, 0, 0]} /><Bar dataKey="f1Pct" name="F1 score" fill="#159b91" radius={[4, 4, 0, 0]} /><Bar dataKey="rocPct" name="ROC-AUC" fill="#9dcac5" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div></section>
      <section className="card p-5"><h3 className="text-sm font-bold text-navy">ROC curves</h3><p className="mt-1 text-[10px] text-slate-400">Discrimination of class 2 (bad credit) on held-out data</p><div className="mt-4 h-[275px]"><ResponsiveContainer><ComposedChart margin={{ top: 8, right: 12, left: -16, bottom: 0 }}><CartesianGrid stroke="#edf1f5" /><XAxis type="number" dataKey="fpr" domain={[0, 1]} tick={{ fontSize: 9, fill: '#9aa8b8' }} label={{ value: 'False positive rate', position: 'insideBottom', offset: -3, fontSize: 9, fill: '#75869a' }} /><YAxis type="number" dataKey="tpr" domain={[0, 1]} tick={{ fontSize: 9, fill: '#9aa8b8' }} label={{ value: 'True positive rate', angle: -90, position: 'insideLeft', fontSize: 9, fill: '#75869a' }} /><Tooltip formatter={value => Number(value).toFixed(3)} /><Legend wrapperStyle={{ fontSize: 9 }} />{comparisons.map((item, index) => <Line key={item.name} data={item.roc_curve} type="monotone" dataKey="tpr" xAxisId={0} name={`${item.name} (AUC ${item.roc_auc.toFixed(2)})`} stroke={['#159b91', '#e3a442', '#42688f'][index]} strokeWidth={2} dot={false} isAnimationActive={false} />)}</ComposedChart></ResponsiveContainer></div></section>
    </div>
    <div className="mb-5 grid gap-5 xl:grid-cols-2">
      <section className="card p-5"><h3 className="text-sm font-bold text-navy">Selected model confusion matrix</h3><p className="mt-1 text-[10px] text-slate-400">Rows = actual class · columns = predicted class · class 2 is bad credit</p><div className="mx-auto mt-5 max-w-sm"><div className="mb-2 grid grid-cols-[90px_1fr_1fr] gap-2 text-center text-[9px] font-semibold text-slate-400"><span /><span>Predicted good</span><span>Predicted bad</span></div>{matrix.map((row, i) => <div key={i} className="mb-2 grid grid-cols-[90px_1fr_1fr] gap-2"><span className="flex items-center text-[9px] font-semibold text-slate-500">{i === 0 ? 'Actual good' : 'Actual bad'}</span>{row.map((count, j) => <span key={j} className={`flex h-16 items-center justify-center rounded-xl text-lg font-bold ${i === j ? 'bg-[#e9f7f5] text-teal' : 'bg-[#fff2ef] text-[#cb7068]'}`}>{count}</span>)}</div>)}</div><div className="mt-4 grid grid-cols-2 gap-3 text-[9px] text-slate-500"><span>Rows: {formatNumber(metrics.test_rows)} test samples</span><span className="text-right">Threshold: 0.50</span></div></section>
      <section className="card p-5"><h3 className="text-sm font-bold text-navy">Global feature importance</h3><p className="mt-1 text-[10px] text-slate-400">Permutation importance on held-out data; not a causal explanation</p><div className="mt-5 h-[245px]"><ResponsiveContainer><BarChart data={featureData} layout="vertical" margin={{ left: 8, right: 15, top: 2, bottom: 2 }}><CartesianGrid stroke="#edf1f5" horizontal={false} /><XAxis type="number" tick={{ fontSize: 9, fill: '#9aa8b8' }} axisLine={false} tickLine={false} /><YAxis type="category" dataKey="name" width={115} tick={{ fontSize: 9, fill: '#75869a' }} axisLine={false} tickLine={false} /><Tooltip /><Bar dataKey="importance" name="Permutation importance" fill="#159b91" radius={[0, 4, 4, 0]} /></BarChart></ResponsiveContainer></div></section>
    </div>
    <div className="card overflow-x-auto p-5"><h3 className="text-sm font-bold text-navy">Evaluation details</h3><table className="mt-4 w-full min-w-[570px] text-left"><thead><tr className="border-b border-slate-100 text-[9px] uppercase tracking-wider text-slate-400"><th className="pb-3">Algorithm</th><th className="pb-3">Accuracy</th><th className="pb-3">Precision</th><th className="pb-3">Recall</th><th className="pb-3">F1 score</th><th className="pb-3">ROC-AUC</th></tr></thead><tbody>{comparisons.map(item => <tr key={item.name} className="border-b border-slate-50 text-[11px] last:border-0"><td className="py-3 font-semibold text-navy">{item.name}{item.name === metrics.selected_model && <span className="ml-2 rounded-full bg-[#eaf7f5] px-2 py-1 text-[8px] font-bold text-teal">SELECTED</span>}</td><td>{formatNumber(item.accuracy * 100, 1)}%</td><td>{formatNumber(item.precision * 100, 1)}%</td><td>{formatNumber(item.recall * 100, 1)}%</td><td>{formatNumber(item.f1 * 100, 1)}%</td><td>{formatNumber(item.roc_auc * 100, 1)}%</td></tr>)}</tbody></table><p className="mt-4 text-[9px] text-slate-400">Data: {metrics.dataset} · {formatNumber(metrics.dataset_rows)} rows · stratified 75/25 train/test split · risk class: German Credit class 2 (bad credit)</p></div>
  </>
}

function HistoryPage({ refresh }) {
  const [items, setItems] = useState([])
  const [search, setSearch] = useState('')
  const [risk, setRisk] = useState('')
  const [prediction, setPrediction] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [detail, setDetail] = useState(null)
  const [selectedIds, setSelectedIds] = useState([])
  const load = useCallback(async () => {
    setLoading(true)
    try {
      const response = await api.get('/history', { params: { search, risk, prediction } })
      setItems(response.data.items)
      setError('')
    } catch (requestError) { setError(errorText(requestError)) }
    finally { setLoading(false) }
  }, [search, risk, prediction])
  useEffect(() => { load() }, [load])
  const remove = async id => {
    if (!window.confirm('Delete this assessment from local history?')) return
    try {
      await api.delete(`/history/${id}`)
      await load()
      refresh()
      if (detail?.id === id) setDetail(null)
    } catch (requestError) { setError(errorText(requestError)) }
  }
  const comparison = items.filter(item => selectedIds.includes(item.id))
  const toggleComparison = id => setSelectedIds(current => current.includes(id)
    ? current.filter(selectedId => selectedId !== id)
    : current.length < 2 ? [...current, id] : [current[1], id])
  const comparisonRows = [
    ['Risk probability', item => `${formatNumber(item.risk_probability * 100, 1)}%`],
    ['Risk category', item => item.risk_level],
    ['Debt-to-income', item => item.analysis?.debt_to_income_ratio == null ? '—' : `${formatNumber(item.analysis.debt_to_income_ratio * 100, 1)}%`],
    ['Proposed monthly EMI', item => item.analysis?.proposed_monthly_emi == null ? '—' : formatNumber(item.analysis.proposed_monthly_emi, 2)],
    ['Monthly income', item => item.analysis?.monthly_income == null ? '—' : formatNumber(item.analysis.monthly_income, 2)],
    ['Remaining monthly income', item => item.analysis?.remaining_monthly_income == null ? '—' : formatNumber(item.analysis.remaining_monthly_income, 2)]
  ]
  const downloadCsv = () => {
    const header = ['ID', 'Applicant', 'Result', 'Risk', 'Probability', 'Model', 'Date']
    const rows = items.map(item => [
      item.id, item.applicant_name, item.prediction, item.risk_level,
      (item.risk_probability * 100).toFixed(1), item.model_name, item.created_at
    ])
    const escapeCell = value => `"${String(value ?? '').replaceAll('"', '""')}"`
    const csv = [header, ...rows].map(row => row.map(escapeCell).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'creditwise-assessment-history.csv'
    link.click()
    URL.revokeObjectURL(url)
  }
  return <>
    <PageIntro eyebrow="Saved records" title="Assessment history" description="Search, filter, inspect, and remove locally stored applicant assessments." />
    <section className="card p-5">
      <div className="mb-5 flex flex-col gap-3 sm:flex-row">
        <label className="relative flex-1"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search applicant name…" className="field pl-9 text-xs" /></label>
        <select value={risk} onChange={event => setRisk(event.target.value)} className="field w-full text-xs sm:w-44"><option value="">All risk levels</option><option>Low</option><option>Medium</option><option>High</option></select>
        <select value={prediction} onChange={event => setPrediction(event.target.value)} className="field w-full text-xs sm:w-52"><option value="">All outcomes</option><option>Creditworthy</option><option>Not Creditworthy</option></select>
        <button type="button" onClick={downloadCsv} disabled={!items.length} className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"><Download size={14} />Export CSV</button>
      </div>
      {error && <p className="mb-4 rounded-lg bg-rose-50 p-3 text-xs text-rose-700">{error}</p>}
      <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left"><thead><tr className="border-b border-slate-100 text-[9px] font-bold uppercase tracking-wider text-slate-400"><th className="pb-3">Applicant</th><th className="pb-3">Result</th><th className="pb-3">Risk level</th><th className="pb-3">Probability</th><th className="pb-3">Model</th><th className="pb-3">Date</th><th className="pb-3 text-right">Actions</th></tr></thead><tbody>{loading ? <tr><td colSpan="7" className="py-10 text-center text-xs text-slate-400"><LoaderCircle size={17} className="mr-2 inline animate-spin" />Loading assessments…</td></tr> : items.length ? items.map(item => <tr key={item.id} className="border-b border-slate-50 last:border-0"><td className="py-3 text-xs font-semibold text-navy">{item.applicant_name}</td><td><ResultBadge value={item.prediction} /></td><td><RiskBadge value={item.risk_level} /></td><td className="text-xs text-slate-600">{formatNumber(item.risk_probability * 100, 1)}%</td><td className="text-[10px] text-slate-500">{item.model_name}</td><td className="text-[10px] text-slate-400">{formatDate(item.created_at)}</td><td className="text-right"><button onClick={() => toggleComparison(item.id)} className={`mr-1 rounded-md px-2 py-1 text-[9px] font-semibold ${selectedIds.includes(item.id) ? 'bg-[#eaf7f5] text-teal' : 'text-slate-400 hover:bg-slate-50'}`}>{selectedIds.includes(item.id) ? 'Selected' : 'Compare'}</button><button onClick={() => downloadReport(item.id)} className="mr-1 rounded-md p-2 text-slate-400 hover:bg-slate-50 hover:text-teal" aria-label="Download PDF report"><Download size={14} /></button><button onClick={async () => { try { const response = await api.get(`/history/${item.id}`); setDetail(response.data) } catch (requestError) { setError(errorText(requestError)) } }} className="mr-1 rounded-md p-2 text-teal hover:bg-teal/5" aria-label="View assessment"><FileText size={15} /></button><button onClick={() => remove(item.id)} className="rounded-md p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label="Delete assessment"><Trash2 size={15} /></button></td></tr>) : <tr><td colSpan="7"><EmptyState icon={FileClock} text={search || risk ? 'No assessments match your filters.' : 'No assessment history yet. Complete an assessment to see it here.'} /></td></tr>}</tbody></table></div>
      <p className="mt-4 border-t border-slate-100 pt-3 text-[9px] text-slate-400">Showing {items.length} saved assessments · Stored locally in SQLite</p>
      {comparison.length === 2 && <div className="mt-5 overflow-x-auto rounded-xl border border-slate-100 bg-slate-50 p-4"><div className="mb-3"><h3 className="text-xs font-bold text-navy">Assessment comparison</h3><p className="text-[9px] text-slate-400">Side-by-side comparison of two saved assessments</p></div><table className="w-full min-w-[450px] text-left text-[10px]"><thead><tr><th className="py-2 text-slate-400">Metric</th>{comparison.map(item => <th key={item.id} className="py-2 font-bold text-navy">{item.applicant_name} · #{item.id}</th>)}</tr></thead><tbody>{comparisonRows.map(([label, value]) => <tr key={label} className="border-t border-slate-200"><td className="py-2 text-slate-500">{label}</td>{comparison.map(item => <td key={item.id} className="py-2 font-semibold text-navy">{value(item)}</td>)}</tr>)}</tbody></table></div>}
    </section>
    {detail && <div className="fixed inset-0 z-40 flex items-center justify-center bg-navy/35 p-4" onClick={() => setDetail(null)}><div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl" onClick={event => event.stopPropagation()}><div className="flex items-start justify-between"><div><p className="text-[10px] font-bold uppercase tracking-widest text-teal">Assessment details</p><h3 className="display mt-1 text-xl font-extrabold text-navy">{detail.applicant_name}</h3></div><button onClick={() => setDetail(null)} aria-label="Close details" className="rounded-lg p-2 text-slate-400 hover:bg-slate-50"><X size={17} /></button></div><div className="mt-5 flex items-center gap-2"><ResultBadge value={detail.prediction} /><RiskBadge value={detail.risk_level} /><span className="text-xs font-bold text-navy">{formatNumber(detail.risk_probability * 100, 1)}% risk probability</span></div><p className="mt-3 text-[10px] text-slate-400">{formatDate(detail.created_at)} · {detail.model_name}</p><div className="mt-5 grid grid-cols-2 gap-3">{Object.entries(detail.inputs || {}).map(([key, value]) => <div key={key} className="rounded-lg bg-slate-50 p-3"><p className="text-[9px] capitalize text-slate-400">{key.replaceAll('_', ' ')}</p><p className="mt-1 text-[11px] font-semibold text-navy">{String(value)}</p></div>)}</div></div></div>}
  </>
}

export default App
