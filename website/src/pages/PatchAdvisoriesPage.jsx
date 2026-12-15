import React, { useState, useEffect, useCallback } from 'react'
import {
  ShieldAlert, Plus, Upload, ChevronDown, ChevronRight, Pencil, Trash2, X,
  Loader2, AlertCircle, CheckCircle2, Lock, Play, Server, Globe, ExternalLink, Shield,
} from 'lucide-react'
import Navbar from '../components/Navbar'
import Footer from '../components/Footer'
import {
  getPatchAdvisories, createPatchAdvisory, updatePatchAdvisory, deletePatchAdvisory,
  importPatchAdvisories, detectPatchAdvisories, fingerprintPatchAdvisory, getAgents,
} from '../services/api'

/* ── Shared style maps ── */
const SEV_CHIP = {
  critical: 'text-red-400 bg-red-500/10 border-red-500/30',
  high:     'text-orange-400 bg-orange-500/10 border-orange-500/30',
  medium:   'text-amber-400 bg-amber-500/10 border-amber-500/30',
  low:      'text-blue-400 bg-blue-500/10 border-blue-500/30',
  info:     'text-slate-400 bg-slate-500/10 border-slate-500/30',
}
const sevKey = (s) => {
  const k = String(s ?? '').toLowerCase()
  return SEV_CHIP[k] ? k : 'info'
}
function SeverityChip({ severity }) {
  return (
    <span className={`text-[10px] font-bold uppercase tracking-wider rounded px-2 py-0.5 border ${SEV_CHIP[sevKey(severity)]}`}>
      {severity || '—'}
    </span>
  )
}

/* Detection status — three states, three colors (never collapse to pass/fail) */
const STATUS_STYLE = {
  Vulnerable:        { cls: 'text-red-400 bg-red-500/10 border-red-500/30',     dot: 'bg-red-500' },
  Patched:           { cls: 'text-green-400 bg-green-500/10 border-green-500/30', dot: 'bg-green-500' },
  NeedsVerification: { cls: 'text-amber-400 bg-amber-500/10 border-amber-500/30', dot: 'bg-amber-500' },
}
function StatusBadge({ status }) {
  const st = STATUS_STYLE[status] ?? STATUS_STYLE.NeedsVerification
  const label = status === 'NeedsVerification' ? 'Needs Verification' : status
  return (
    <span className={`inline-flex items-center gap-1.5 text-[11px] font-bold rounded-full px-2.5 py-0.5 border ${st.cls}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${st.dot}`} /> {label}
    </span>
  )
}

const inputCls =
  'w-full bg-white/5 border border-white/15 focus:border-crimson-500 text-white placeholder-gray-600 px-3.5 py-2.5 rounded-xl text-sm outline-none transition-colors'

function Toast({ toast, onClose }) {
  if (!toast) return null
  return (
    <div className="fixed bottom-20 right-5 z-[60] max-w-sm bg-navy-900 border border-white/15 rounded-xl shadow-2xl px-4 py-3 flex items-start gap-2.5 animate-fade-up">
      <CheckCircle2 className="w-4 h-4 text-green-400 mt-0.5 shrink-0" />
      <p className="text-sm text-gray-200 flex-1">{toast}</p>
      <button onClick={onClose} className="text-gray-500 hover:text-white shrink-0"><X className="w-4 h-4" /></button>
    </div>
  )
}

/* ─────────────────────────── Advisory form modal ─────────────────────────── */
const EMPTY_RULE = { osPattern: '', softwarePattern: '', requiredKbs: '', fixedVersion: '', note: '' }

function AdvisoryFormModal({ open, initial, onClose, onSaved, notify }) {
  const [form, setForm] = useState(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!open) return
    setError(null)
    if (initial) {
      setForm({
        cveId: initial.cveId ?? '', name: initial.name ?? '', component: initial.component ?? '',
        severity: initial.severity ?? 'High', cvssScore: initial.cvssScore ?? '',
        vulnerabilityType: initial.vulnerabilityType ?? '', summary: initial.summary ?? '',
        references: (initial.references ?? []).join('\n'),
        enabled: initial.enabled ?? true,
        rules: (initial.rules ?? []).map((r) => ({
          osPattern: r.osPattern ?? '', softwarePattern: r.softwarePattern ?? '',
          requiredKbs: (r.requiredKbs ?? []).join(', '), fixedVersion: r.fixedVersion ?? '', note: r.note ?? '',
        })),
      })
    } else {
      setForm({ cveId: '', name: '', component: '', severity: 'High', cvssScore: '', vulnerabilityType: '',
        summary: '', references: '', enabled: true, rules: [{ ...EMPTY_RULE }] })
    }
  }, [open, initial])

  if (!open || !form) return null

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))
  const setRule = (i, k, v) => setForm((f) => ({ ...f, rules: f.rules.map((r, j) => (j === i ? { ...r, [k]: v } : r)) }))
  const addRule = () => setForm((f) => ({ ...f, rules: [...f.rules, { ...EMPTY_RULE }] }))
  const delRule = (i) => setForm((f) => ({ ...f, rules: f.rules.filter((_, j) => j !== i) }))

  const submit = async (e) => {
    e.preventDefault()
    if (!form.cveId.trim() || !form.component.trim()) {
      setError('CVE ID and Component are required.')
      return
    }
    setSaving(true); setError(null)
    const payload = {
      cveId: form.cveId.trim(), name: form.name.trim() || undefined, component: form.component.trim(),
      severity: form.severity || undefined,
      cvssScore: form.cvssScore === '' ? undefined : Number(form.cvssScore),
      vulnerabilityType: form.vulnerabilityType.trim() || undefined,
      summary: form.summary.trim() || undefined,
      references: form.references.split('\n').map((s) => s.trim()).filter(Boolean),
      enabled: form.enabled,
      rules: form.rules
        .filter((r) => r.osPattern || r.softwarePattern || r.requiredKbs || r.fixedVersion)
        .map((r) => ({
          osPattern: r.osPattern.trim(),
          softwarePattern: r.softwarePattern.trim() || null,
          requiredKbs: r.requiredKbs.split(',').map((s) => s.trim()).filter(Boolean),
          fixedVersion: r.fixedVersion.trim() || null,
          note: r.note.trim() || null,
        })),
    }
    try {
      if (initial) {
        await updatePatchAdvisory(initial.id, payload)
        notify('Advisory updated.')
      } else {
        await createPatchAdvisory(payload)
        notify('Advisory created.')
      }
      onSaved()
      onClose()
    } catch (err) {
      setError(err?.message || 'Could not save advisory — please try again.')
    }
    setSaving(false)
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-2xl bg-navy-900 border border-white/10 rounded-2xl shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="sticky top-0 bg-navy-900 flex items-center justify-between px-6 py-4 border-b border-white/10 z-10">
          <h2 className="text-lg font-bold text-white">{initial ? 'Edit advisory' : 'Add advisory'}</h2>
          <button onClick={onClose} className="text-gray-500 hover:text-white"><X className="w-5 h-5" /></button>
        </div>
        <form onSubmit={submit} className="px-6 py-5 space-y-4">
          {error && (
            <div className="flex items-start gap-2 bg-red-500/10 border border-red-500/30 text-red-400 rounded-xl px-4 py-3 text-sm">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" /> {error}
            </div>
          )}
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-gray-400 mb-1.5">CVE ID <span className="text-crimson-400">*</span></label>
              <input required value={form.cveId} onChange={set('cveId')} placeholder="CVE-2027-00001" className={inputCls} />
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1.5">Component <span className="text-crimson-400">*</span></label>
              <input required value={form.component} onChange={set('component')} placeholder="IIS · ASP.NET · HTTP.sys" className={inputCls} />
            </div>
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1.5">Name</label>
            <input value={form.name} onChange={set('name')} placeholder="FrostByte" className={inputCls} />
          </div>
          <div className="grid sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs text-gray-400 mb-1.5">Severity</label>
              <select value={form.severity} onChange={set('severity')} className={`${inputCls} cursor-pointer`}>
                {['Critical', 'High', 'Medium', 'Low', 'Info'].map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1.5">CVSS</label>
              <input type="number" min="0" max="10" step="0.1" value={form.cvssScore} onChange={set('cvssScore')} placeholder="9.1" className={inputCls} />
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1.5">Vulnerability type</label>
              <input value={form.vulnerabilityType} onChange={set('vulnerabilityType')} placeholder="RCE" className={inputCls} />
            </div>
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1.5">Summary</label>
            <textarea value={form.summary} onChange={set('summary')} rows={2} className={`${inputCls} resize-none`} />
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1.5">References (one URL per line)</label>
            <textarea value={form.references} onChange={set('references')} rows={2} placeholder="https://msrc.microsoft.com/..." className={`${inputCls} resize-none font-mono text-xs`} />
          </div>

          {/* Rules editor */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="block text-xs text-gray-400">Detection rules</label>
              <button type="button" onClick={addRule} className="inline-flex items-center gap-1 text-xs text-crimson-400 hover:text-crimson-300">
                <Plus className="w-3.5 h-3.5" /> Add rule
              </button>
            </div>
            <div className="space-y-3">
              {form.rules.map((r, i) => (
                <div key={i} className="bg-white/[0.03] border border-white/10 rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500">Rule {i + 1}</span>
                    <button type="button" onClick={() => delRule(i)} className="text-gray-500 hover:text-red-400"><X className="w-3.5 h-3.5" /></button>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-2">
                    <input value={r.osPattern} onChange={(e) => setRule(i, 'osPattern', e.target.value)} placeholder="OS pattern — e.g. Server 2022" className={inputCls} />
                    <input value={r.softwarePattern} onChange={(e) => setRule(i, 'softwarePattern', e.target.value)} placeholder="Software pattern — e.g. .NET Framework" className={inputCls} />
                    <input value={r.requiredKbs} onChange={(e) => setRule(i, 'requiredKbs', e.target.value)} placeholder="Required KBs — KB5200001, KB..." className={inputCls} />
                    <input value={r.fixedVersion} onChange={(e) => setRule(i, 'fixedVersion', e.target.value)} placeholder="Fixed version — e.g. 4.8.5" className={inputCls} />
                  </div>
                  <input value={r.note} onChange={(e) => setRule(i, 'note', e.target.value)} placeholder="Note (optional)" className={inputCls} />
                </div>
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-sm text-gray-300 cursor-pointer">
            <input type="checkbox" checked={form.enabled} onChange={set('enabled')} className="w-4 h-4 rounded accent-crimson-500" />
            Enabled
          </label>

          <button type="submit" disabled={saving} className="w-full flex items-center justify-center gap-2 bg-crimson-500 hover:bg-crimson-600 disabled:opacity-60 text-white font-semibold py-2.5 rounded-xl text-sm transition-colors">
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            {initial ? 'Save changes' : 'Create advisory'}
          </button>
        </form>
      </div>
    </div>
  )
}

/* ─────────────────────────── Import modal ─────────────────────────── */
function ImportModal({ open, onClose, onImported, notify }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => { if (open) { setText(''); setError(null) } }, [open])
  if (!open) return null

  const onFile = (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => setText(String(reader.result ?? ''))
    reader.readAsText(file)
  }

  const submit = async () => {
    let parsed
    try {
      const json = JSON.parse(text)
      parsed = Array.isArray(json) ? json : (json.advisories ?? json.Advisories)
      if (!Array.isArray(parsed)) throw new Error('Expected an array of advisories, or { "advisories": [...] }.')
    } catch (err) {
      setError(err?.message?.startsWith('Expected') ? err.message : 'Invalid JSON — ' + (err?.message || 'could not parse.'))
      return
    }
    const bad = parsed.find((a) => !a?.cveId || !a?.component)
    if (bad) { setError('Every advisory needs a cveId and a component.'); return }
    setBusy(true); setError(null)
    try {
      const res = await importPatchAdvisories(parsed)
      notify(`Imported — ${res?.created ?? 0} created, ${res?.updated ?? 0} updated, ${res?.skipped ?? 0} skipped.`)
      onImported()
      onClose()
    } catch (err) {
      setError(err?.message || 'Import failed — please try again.')
    }
    setBusy(false)
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-lg bg-navy-900 border border-white/10 rounded-2xl shadow-2xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <h2 className="text-lg font-bold text-white">Import advisory feed</h2>
          <button onClick={onClose} className="text-gray-500 hover:text-white"><X className="w-5 h-5" /></button>
        </div>
        <div className="px-6 py-5 space-y-4">
          {error && (
            <div className="flex items-start gap-2 bg-red-500/10 border border-red-500/30 text-red-400 rounded-xl px-4 py-3 text-sm">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" /> {error}
            </div>
          )}
          <p className="text-xs text-gray-400">Paste a JSON array of advisories (or <span className="font-mono">{'{ "advisories": [...] }'}</span>), or upload a .json file. Upserts by CVE ID.</p>
          <label className="inline-flex items-center gap-2 text-sm text-gray-300 bg-white/5 hover:bg-white/10 border border-white/15 rounded-xl px-4 py-2 cursor-pointer transition-colors">
            <Upload className="w-4 h-4" /> Choose .json file
            <input type="file" accept="application/json,.json" onChange={onFile} className="hidden" />
          </label>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={10}
            placeholder='[{ "cveId": "CVE-2027-00001", "component": "IIS", "rules": [ ... ] }]'
            className={`${inputCls} resize-none font-mono text-xs`} />
          <button onClick={submit} disabled={busy || !text.trim()} className="w-full flex items-center justify-center gap-2 bg-crimson-500 hover:bg-crimson-600 disabled:opacity-50 text-white font-semibold py-2.5 rounded-xl text-sm transition-colors">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />} Import
          </button>
        </div>
      </div>
    </div>
  )
}

/* ─────────────────────────── Advisory row ─────────────────────────── */
function AdvisoryRow({ adv, expanded, onToggle, onEdit, onDelete }) {
  const builtIn = adv.builtIn === true || adv.userId === 0 || adv.source === 'built-in'
  const rules = adv.rules ?? []
  const refs = adv.references ?? []
  return (
    <>
      <tr className="border-b border-white/5 hover:bg-white/[0.02] transition-colors">
        <td className="px-3 py-3">
          <button onClick={onToggle} className="text-gray-500 hover:text-white">
            {expanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          </button>
        </td>
        <td className="px-3 py-3 font-mono text-xs text-crimson-400 font-semibold whitespace-nowrap">{adv.cveId}</td>
        <td className="px-3 py-3 text-sm text-white">{adv.name || '—'}</td>
        <td className="px-3 py-3 text-xs text-gray-300">{adv.component}</td>
        <td className="px-3 py-3"><SeverityChip severity={adv.severity} /></td>
        <td className="px-3 py-3 text-xs text-gray-300 font-mono">{adv.cvssScore != null ? Number(adv.cvssScore).toFixed(1) : '—'}</td>
        <td className="px-3 py-3">
          {builtIn
            ? <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-300 bg-slate-500/10 border border-slate-500/30 rounded px-1.5 py-0.5"><Lock className="w-3 h-3" /> Built-in</span>
            : <span className="text-[10px] font-semibold text-violet-300 bg-violet-500/10 border border-violet-500/30 rounded px-1.5 py-0.5">Custom</span>}
        </td>
        <td className="px-3 py-3">
          {adv.enabled
            ? <span className="text-[10px] font-semibold text-green-400">● Enabled</span>
            : <span className="text-[10px] font-semibold text-gray-500">○ Disabled</span>}
        </td>
        <td className="px-3 py-3 text-xs text-gray-400 text-center">{rules.length}</td>
        <td className="px-3 py-3">
          {builtIn ? (
            <span title="Built-in advisories are read-only — add a custom copy to override." className="text-gray-600 cursor-help"><Lock className="w-4 h-4" /></span>
          ) : (
            <div className="flex items-center gap-2">
              <button onClick={() => onEdit(adv)} className="text-gray-400 hover:text-white" title="Edit"><Pencil className="w-4 h-4" /></button>
              <button onClick={() => onDelete(adv)} className="text-gray-400 hover:text-red-400" title="Delete"><Trash2 className="w-4 h-4" /></button>
            </div>
          )}
        </td>
      </tr>
      {expanded && (
        <tr className="bg-white/[0.02] border-b border-white/5">
          <td colSpan={10} className="px-6 py-4">
            {adv.summary && <p className="text-sm text-gray-300 mb-3 max-w-3xl">{adv.summary}</p>}
            {rules.length > 0 && (
              <div className="mb-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500 mb-1.5">Rules</p>
                <div className="space-y-1.5">
                  {rules.map((r, i) => (
                    <div key={i} className="text-xs text-gray-300 flex flex-wrap items-center gap-2">
                      <span className="font-mono text-gray-400">{r.osPattern || r.softwarePattern || 'any'}</span>
                      <ChevronRight className="w-3 h-3 text-gray-600" />
                      {(r.requiredKbs ?? []).length > 0 && (
                        <span className="flex flex-wrap gap-1">
                          {r.requiredKbs.map((kb) => <span key={kb} className="font-mono text-[10px] bg-white/5 border border-white/10 rounded px-1.5 py-0.5">{kb}</span>)}
                        </span>
                      )}
                      {r.fixedVersion && <span className="font-mono text-green-400 text-[10px]">fixed in {r.fixedVersion}</span>}
                      {r.note && <span className="text-gray-500 italic">— {r.note}</span>}
                    </div>
                  ))}
                </div>
              </div>
            )}
            {refs.length > 0 && (
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500 mb-1.5">References</p>
                <div className="space-y-1">
                  {refs.map((u, i) => (
                    <a key={i} href={u} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 text-xs text-crimson-400 hover:text-crimson-300">
                      <ExternalLink className="w-3 h-3 shrink-0" /> <span className="truncate">{u}</span>
                    </a>
                  ))}
                </div>
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  )
}

/* ─────────────────────────── Advisories tab ─────────────────────────── */
function AdvisoriesTab({ notify }) {
  const [advisories, setAdvisories] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [enabledOnly, setEnabledOnly] = useState(false)
  const [expandedId, setExpandedId] = useState(null)
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [importOpen, setImportOpen] = useState(false)

  const load = useCallback(() => {
    setLoading(true); setError(null)
    getPatchAdvisories(enabledOnly)
      .then((d) => setAdvisories(Array.isArray(d) ? d : (d?.advisories ?? [])))
      .catch(() => setError('Could not load advisories — please try again.'))
      .finally(() => setLoading(false))
  }, [enabledOnly])

  useEffect(() => { load() }, [load])

  const onDelete = async (adv) => {
    if (!window.confirm(`Delete advisory ${adv.cveId}? This cannot be undone.`)) return
    try {
      await deletePatchAdvisory(adv.id)
      notify('Advisory deleted.')
      load()
    } catch (err) {
      notify(err?.message || 'Delete failed.')
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <label className="flex items-center gap-2 text-sm text-gray-300 cursor-pointer">
          <input type="checkbox" checked={enabledOnly} onChange={(e) => setEnabledOnly(e.target.checked)} className="w-4 h-4 rounded accent-crimson-500" />
          Enabled only
        </label>
        <div className="flex items-center gap-2.5">
          <button onClick={() => setImportOpen(true)} className="inline-flex items-center gap-2 bg-white/8 hover:bg-white/15 border border-white/15 text-white font-semibold px-4 py-2 rounded-xl text-sm transition-colors">
            <Upload className="w-4 h-4" /> Import feed
          </button>
          <button onClick={() => { setEditing(null); setFormOpen(true) }} className="inline-flex items-center gap-2 bg-crimson-500 hover:bg-crimson-600 text-white font-semibold px-4 py-2 rounded-xl text-sm transition-colors">
            <Plus className="w-4 h-4" /> Add advisory
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 bg-red-500/10 border border-red-500/30 text-red-400 rounded-xl px-4 py-3 text-sm mb-4">
          <AlertCircle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-20"><Loader2 className="w-7 h-7 text-crimson-400 animate-spin" /></div>
      ) : advisories.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <ShieldAlert className="w-10 h-10 text-gray-600 mb-3" />
          <p className="text-white font-semibold mb-1">No advisories yet</p>
          <p className="text-gray-500 text-sm">Add one or import a feed to start matching installed KBs.</p>
        </div>
      ) : (
        <div className="border border-white/10 rounded-2xl overflow-hidden overflow-x-auto">
          <table className="w-full text-sm min-w-[920px]">
            <thead>
              <tr className="bg-white/3 border-b border-white/10 text-[10px] font-semibold text-gray-400 uppercase tracking-wider">
                <th className="px-3 py-3 w-8" />
                <th className="px-3 py-3 text-left">CVE</th>
                <th className="px-3 py-3 text-left">Name</th>
                <th className="px-3 py-3 text-left">Component</th>
                <th className="px-3 py-3 text-left">Severity</th>
                <th className="px-3 py-3 text-left">CVSS</th>
                <th className="px-3 py-3 text-left">Source</th>
                <th className="px-3 py-3 text-left">Enabled</th>
                <th className="px-3 py-3 text-center">Rules</th>
                <th className="px-3 py-3 text-left">Actions</th>
              </tr>
            </thead>
            <tbody>
              {advisories.map((adv) => (
                <AdvisoryRow
                  key={adv.id}
                  adv={adv}
                  expanded={expandedId === adv.id}
                  onToggle={() => setExpandedId(expandedId === adv.id ? null : adv.id)}
                  onEdit={(a) => { setEditing(a); setFormOpen(true) }}
                  onDelete={onDelete}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      <AdvisoryFormModal open={formOpen} initial={editing} onClose={() => setFormOpen(false)} onSaved={load} notify={notify} />
      <ImportModal open={importOpen} onClose={() => setImportOpen(false)} onImported={load} notify={notify} />
    </div>
  )
}

/* ─────────────────────────── Detection tab ─────────────────────────── */
function DetectionTab({ notify }) {
  const [agents, setAgents] = useState([])
  const [agentId, setAgentId] = useState('')
  const [promote, setPromote] = useState(false)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState(null)
  const [result, setResult] = useState(null)

  useEffect(() => {
    getAgents().then((d) => setAgents(Array.isArray(d) ? d : (d?.agents ?? d?.items ?? []))).catch(() => {})
  }, [])

  const run = async () => {
    setRunning(true); setError(null)
    try {
      const res = await detectPatchAdvisories({ agentId, promote, ingest: promote })
      setResult(res)
      if (promote && (res?.remediationCreated || res?.promotedToFindings)) {
        notify(`${res.promotedToFindings ?? res.remediationCreated} finding(s) added to the remediation queue.`)
      }
    } catch (err) {
      setError(err?.message || 'Detection failed — please try again.')
    }
    setRunning(false)
  }

  const detections = result?.detections ?? []
  // group by host
  const groups = detections.reduce((acc, d) => {
    const key = d.agentName || d.assetName || d.agentId || 'Unknown host'
    ;(acc[key] ??= []).push(d)
    return acc
  }, {})

  const counters = [
    { label: 'Vulnerable',         value: result?.vulnerable ?? 0,        cls: 'text-red-400 border-red-500/30 bg-red-500/[0.06]' },
    { label: 'Needs Verification', value: result?.needsVerification ?? 0, cls: 'text-amber-400 border-amber-500/30 bg-amber-500/[0.06]' },
    { label: 'Patched',            value: result?.patched ?? 0,           cls: 'text-green-400 border-green-500/30 bg-green-500/[0.06]' },
  ]

  return (
    <div>
      {/* Controls */}
      <div className="flex flex-wrap items-end gap-3 mb-5 bg-white/[0.03] border border-white/10 rounded-2xl p-4">
        <div className="min-w-[200px]">
          <label className="block text-xs text-gray-400 mb-1.5">Host</label>
          <select value={agentId} onChange={(e) => setAgentId(e.target.value)} className={`${inputCls} cursor-pointer`}>
            <option value="">All hosts</option>
            {agents.map((a) => {
              const id = a.id ?? a.agentId ?? a.Id
              const name = a.name ?? a.hostname ?? a.agentName ?? id
              return id ? <option key={id} value={id}>{name}</option> : null
            })}
          </select>
        </div>
        <label className="flex items-center gap-2 text-sm text-gray-300 cursor-pointer pb-2.5">
          <input type="checkbox" checked={promote} onChange={(e) => setPromote(e.target.checked)} className="w-4 h-4 rounded accent-crimson-500" />
          Also add to remediation queue
        </label>
        <button onClick={run} disabled={running} className="ml-auto inline-flex items-center gap-2 bg-crimson-500 hover:bg-crimson-600 disabled:opacity-60 text-white font-semibold px-5 py-2.5 rounded-xl text-sm transition-colors">
          {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />} Run detection
        </button>
      </div>

      {error && (
        <div className="flex items-center gap-2 bg-red-500/10 border border-red-500/30 text-red-400 rounded-xl px-4 py-3 text-sm mb-4">
          <AlertCircle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}

      {!result && !running && (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <ShieldAlert className="w-10 h-10 text-gray-600 mb-3" />
          <p className="text-white font-semibold mb-1">Run a detection</p>
          <p className="text-gray-500 text-sm">Matches each host's installed KBs against the advisory catalog.</p>
        </div>
      )}

      {result && (
        <>
          {/* Counters */}
          <div className="grid grid-cols-3 gap-3 mb-4">
            {counters.map((c) => (
              <div key={c.label} className={`rounded-2xl border px-4 py-5 text-center ${c.cls}`}>
                <p className="text-3xl font-extrabold leading-none">{c.value}</p>
                <p className="text-xs mt-1.5 opacity-80">{c.label}</p>
              </div>
            ))}
          </div>

          {/* NeedsVerification helper */}
          {(result.needsVerification ?? 0) > 0 && (
            <div className="flex items-start gap-2 bg-amber-500/8 border border-amber-500/25 text-amber-300 rounded-xl px-4 py-3 text-sm mb-4">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span><b>Needs Verification</b> is not a pass — those hosts didn't report installed KBs. Update the agent to report installed updates for a confirmed result.</span>
            </div>
          )}

          {detections.length === 0 ? (
            <p className="text-center text-gray-500 text-sm py-10">No detections returned.</p>
          ) : (
            <div className="space-y-5">
              {Object.entries(groups).map(([host, items]) => (
                <div key={host} className="border border-white/10 rounded-2xl overflow-hidden">
                  <div className="flex items-center gap-2 px-4 py-2.5 bg-white/5 border-b border-white/10">
                    <Server className="w-3.5 h-3.5 text-gray-500" />
                    <span className="text-sm font-semibold text-white">{host}</span>
                    <span className="text-xs text-gray-500">· {items.length} finding{items.length !== 1 ? 's' : ''}</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm min-w-[820px]">
                      <thead>
                        <tr className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider border-b border-white/10">
                          <th className="px-4 py-2.5 text-left">CVE</th>
                          <th className="px-4 py-2.5 text-left">Component</th>
                          <th className="px-4 py-2.5 text-left">Status</th>
                          <th className="px-4 py-2.5 text-left">Confidence</th>
                          <th className="px-4 py-2.5 text-left">Required KB</th>
                          <th className="px-4 py-2.5 text-left">Evidence / Recommendation</th>
                        </tr>
                      </thead>
                      <tbody>
                        {items.map((d, i) => (
                          <tr key={i} className="border-b border-white/5 last:border-0 align-top">
                            <td className="px-4 py-3">
                              <div className="font-mono text-xs text-crimson-400 font-semibold">{d.cveId}</div>
                              {d.name && <div className="text-[11px] text-gray-500">{d.name}</div>}
                            </td>
                            <td className="px-4 py-3 text-xs text-gray-300">{d.component}</td>
                            <td className="px-4 py-3"><StatusBadge status={d.status} /></td>
                            <td className="px-4 py-3 text-xs text-gray-400">{d.confidence || '—'}</td>
                            <td className="px-4 py-3 font-mono text-xs text-gray-300">{d.requiredKb || '—'}</td>
                            <td className="px-4 py-3 max-w-md">
                              {d.evidence && <p className="text-xs text-gray-400">{d.evidence}</p>}
                              {d.recommendation && <p className="text-xs text-gray-300 mt-1">→ {d.recommendation}</p>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}

/* ─────────────────────────── Fingerprint tab ─────────────────────────── */
function FingerprintTab() {
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [result, setResult] = useState(null)

  const run = async (e) => {
    e.preventDefault()
    setBusy(true); setError(null)
    try {
      setResult(await fingerprintPatchAdvisory(url.trim()))
    } catch (err) {
      setError(err?.message || 'Fingerprint failed — please try again.')
    }
    setBusy(false)
  }

  const findings = result?.findings ?? []
  const FSTAT = {
    Failed: 'text-red-400 bg-red-500/10 border-red-500/30',
    Passed: 'text-green-400 bg-green-500/10 border-green-500/30',
    Info:   'text-slate-400 bg-slate-500/10 border-slate-500/30',
  }

  return (
    <div>
      <form onSubmit={run} className="flex flex-col sm:flex-row gap-3 mb-5">
        <div className="relative flex-1">
          <Globe className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
          <input type="url" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://target/" className={`${inputCls} pl-10`} />
        </div>
        <button type="submit" disabled={busy} className="inline-flex items-center justify-center gap-2 bg-crimson-500 hover:bg-crimson-600 disabled:opacity-60 text-white font-semibold px-5 py-2.5 rounded-xl text-sm transition-colors">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />} Fingerprint
        </button>
      </form>

      <p className="text-xs text-gray-500 mb-5">Agentless web probe — infers component/patch exposure from an HTTP response. Results are <span className="text-gray-400">Potential</span> confidence; confirm with KB-based detection on the host.</p>

      {error && (
        <div className="flex items-center gap-2 bg-red-500/10 border border-red-500/30 text-red-400 rounded-xl px-4 py-3 text-sm mb-4">
          <AlertCircle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}

      {result && (
        findings.length === 0 ? (
          <p className="text-center text-gray-500 text-sm py-10">No findings for {result.url}.</p>
        ) : (
          <div className="border border-white/10 rounded-2xl overflow-hidden overflow-x-auto">
            <table className="w-full text-sm min-w-[760px]">
              <thead>
                <tr className="bg-white/3 border-b border-white/10 text-[10px] font-semibold text-gray-400 uppercase tracking-wider">
                  <th className="px-4 py-3 text-left">Check</th>
                  <th className="px-4 py-3 text-left">Status</th>
                  <th className="px-4 py-3 text-left">Severity</th>
                  <th className="px-4 py-3 text-left">CVE</th>
                  <th className="px-4 py-3 text-left">Details</th>
                </tr>
              </thead>
              <tbody>
                {findings.map((fd, i) => (
                  <tr key={i} className="border-b border-white/5 last:border-0 align-top">
                    <td className="px-4 py-3 text-xs text-white">{fd.checkName}</td>
                    <td className="px-4 py-3">
                      <span className={`text-[10px] font-bold uppercase rounded px-1.5 py-0.5 border ${FSTAT[fd.status] ?? FSTAT.Info}`}>{fd.status}</span>
                    </td>
                    <td className="px-4 py-3"><SeverityChip severity={fd.severity} /></td>
                    <td className="px-4 py-3 font-mono text-xs text-crimson-400">{fd.cveId || '—'}</td>
                    <td className="px-4 py-3 max-w-md">
                      {fd.technicalDetails && <p className="text-xs text-gray-400">{fd.technicalDetails}</p>}
                      {fd.recommendation && <p className="text-xs text-gray-300 mt-1">→ {fd.recommendation}</p>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
    </div>
  )
}

/* ─────────────────────────── Page ─────────────────────────── */
const TABS = [
  { id: 'advisories',  label: 'Advisories',      icon: ShieldAlert },
  { id: 'detection',   label: 'Detection',       icon: Shield },
  { id: 'fingerprint', label: 'Web Fingerprint', icon: Globe },
]

export default function PatchAdvisoriesPage() {
  const [tab, setTab] = useState('advisories')
  const [toast, setToast] = useState(null)
  const notify = (msg) => { setToast(msg); setTimeout(() => setToast(null), 4000) }

  return (
    <div className="min-h-screen page-bg flex flex-col">
      <Navbar />
      <main className="flex-1 max-w-6xl mx-auto w-full px-4 pt-24 pb-16">
        <div className="mb-6">
          <h1 className="text-2xl font-extrabold text-white">Patch Advisory Detector</h1>
          <p className="text-sm text-gray-400 mt-1">
            Component/patch-level CVEs (IIS, ASP.NET, HTTP.sys) matched against installed Windows KBs. Detections can be pushed into the Patch Risk &amp; Remediation queue.
          </p>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-white/10 mb-7">
          {TABS.map((t) => (
            <button key={t.id} onClick={() => setTab(t.id)}
              className={`flex items-center gap-1.5 px-5 py-2.5 text-sm font-semibold border-b-2 -mb-px transition-colors ${
                tab === t.id ? 'border-crimson-500 text-white' : 'border-transparent text-gray-500 hover:text-gray-300'
              }`}>
              <t.icon className="w-3.5 h-3.5" /> {t.label}
            </button>
          ))}
        </div>

        {tab === 'advisories'  && <AdvisoriesTab notify={notify} />}
        {tab === 'detection'   && <DetectionTab notify={notify} />}
        {tab === 'fingerprint' && <FingerprintTab />}
      </main>
      <Toast toast={toast} onClose={() => setToast(null)} />
      <Footer />
    </div>
  )
}
