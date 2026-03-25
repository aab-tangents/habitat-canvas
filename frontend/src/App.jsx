import { useState, useEffect, useCallback, useRef } from 'react'
import { Tldraw, getSnapshot, loadSnapshot } from 'tldraw'
import 'tldraw/tldraw.css'
import './App.css'

// ─── Auth screen ───────────────────────────────────────────────────────────────
function LoginScreen({ onLogin }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError]       = useState('')
  const [loading, setLoading]   = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.toLowerCase().trim(), password }),
      })
      const data = await res.json()
      if (data.ok) {
        onLogin(data)
      } else {
        setError('Invalid username or password')
      }
    } catch {
      setError('Connection error')
    }
    setLoading(false)
  }

  return (
    <div className="login-wrap">
      <div className="login-card">
        <div className="login-brand">
          <div className="brand-dot" />
          <span className="brand-name">Habitat</span>
        </div>
        <h2 className="login-title">Sign in</h2>
        <form onSubmit={submit}>
          <div className="field">
            <label>Username</label>
            <input
              autoFocus
              value={username}
              onChange={e => setUsername(e.target.value)}
              placeholder="ali or walid"
            />
          </div>
          <div className="field">
            <label>Password</label>
            <input
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              placeholder="••••••••"
            />
          </div>
          {error && <div className="login-error">{error}</div>}
          <button type="submit" className="btn-primary" disabled={loading}>
            {loading ? 'Signing in…' : 'Continue'}
          </button>
        </form>
      </div>
    </div>
  )
}

// ─── Sidebar ───────────────────────────────────────────────────────────────────
function Sidebar({ canvases, activeId, onSelect, onCreate, onRename, onDelete, user, onLogout }) {
  const [newName, setNewName] = useState('')
  const [editingId, setEditingId] = useState(null)
  const [editName, setEditName]   = useState('')

  const handleCreate = () => {
    if (!newName.trim()) return
    onCreate(newName.trim())
    setNewName('')
  }

  return (
    <div className="sidebar">
      <div className="sidebar-header">
        <div className="sidebar-brand">
          <div className="brand-dot" />
          <span className="brand-name">Habitat</span>
        </div>
        <div className="sidebar-sub">Canvas</div>
      </div>

      <div className="sidebar-section">
        <div className="sidebar-label">Canvases</div>
        <div className="canvas-list">
          {canvases.map(c => (
            <div key={c.id} className={`canvas-item ${c.id === activeId ? 'active' : ''}`}>
              {editingId === c.id ? (
                <input
                  className="rename-input"
                  value={editName}
                  autoFocus
                  onChange={e => setEditName(e.target.value)}
                  onBlur={() => { onRename(c.id, editName); setEditingId(null) }}
                  onKeyDown={e => {
                    if (e.key === 'Enter') { onRename(c.id, editName); setEditingId(null) }
                    if (e.key === 'Escape') setEditingId(null)
                  }}
                />
              ) : (
                <span className="canvas-name" onClick={() => onSelect(c.id)}>{c.name}</span>
              )}
              <div className="canvas-actions">
                <button
                  className="icon-btn"
                  title="Rename"
                  onClick={() => { setEditingId(c.id); setEditName(c.name) }}
                >✎</button>
                {c.id !== 'default' && (
                  <button
                    className="icon-btn danger"
                    title="Delete"
                    onClick={() => {
                      if (window.confirm(`Delete "${c.name}"?`)) onDelete(c.id)
                    }}
                  >✕</button>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="new-canvas-row">
          <input
            className="new-canvas-input"
            value={newName}
            onChange={e => setNewName(e.target.value)}
            placeholder="New canvas name…"
            onKeyDown={e => e.key === 'Enter' && handleCreate()}
          />
          <button className="btn-create" onClick={handleCreate} disabled={!newName.trim()}>+</button>
        </div>
      </div>

      <div className="sidebar-footer">
        <div className="user-pill">
          <span className="user-avatar">{user?.name?.[0] || 'A'}</span>
          <span className="user-name">{user?.name}</span>
        </div>
        <button className="btn-ghost" onClick={onLogout}>Sign out</button>
      </div>
    </div>
  )
}

// ─── Canvas view ───────────────────────────────────────────────────────────────
function CanvasView({ canvasId }) {
  const saveTimer = useRef(null)
  const isSaving  = useRef(false)
  const editorRef = useRef(null)

  const handleMount = useCallback(async (editor) => {
    editorRef.current = editor

    // Load snapshot
    try {
      const res  = await fetch(`/api/canvases/${canvasId}/snapshot`)
      const snap = await res.json()
      if (snap?.document?.store && Object.keys(snap.document.store).length > 0) {
        loadSnapshot(editor.store, snap)
      }
    } catch (e) {
      console.warn('Load failed:', e)
    }

    // Debounced save — listen to store changes
    editor.store.listen(
      () => {
        clearTimeout(saveTimer.current)
        saveTimer.current = setTimeout(async () => {
          if (isSaving.current) return
          isSaving.current = true
          try {
            const snapshot = getSnapshot(editor.store)
            await fetch(`/api/canvases/${canvasId}/snapshot`, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ snapshot }),
            })
          } catch (err) {
            console.warn('Save failed:', err)
          }
          isSaving.current = false
        }, 1500)
      },
      { source: 'user', scope: 'document' }
    )
  }, [canvasId])

  return (
    <div className="canvas-wrap">
      <Tldraw key={canvasId} onMount={handleMount} />
    </div>
  )
}

// ─── App ───────────────────────────────────────────────────────────────────────
export default function App() {
  const [user,     setUser]     = useState(() => {
    try { return JSON.parse(sessionStorage.getItem('hc_user')) } catch { return null }
  })
  const [canvases, setCanvases] = useState([])
  const [activeId, setActiveId] = useState('default')

  const loadCanvases = async () => {
    try {
      const res  = await fetch('/api/canvases')
      const data = await res.json()
      setCanvases(data)
    } catch {}
  }

  useEffect(() => {
    if (user) loadCanvases()
  }, [user])

  const handleLogin = (userData) => {
    sessionStorage.setItem('hc_user', JSON.stringify(userData))
    setUser(userData)
  }

  const handleLogout = () => {
    sessionStorage.removeItem('hc_user')
    setUser(null)
  }

  const handleSelect = (id) => setActiveId(id)

  const handleCreate = async (name) => {
    try {
      const res  = await fetch('/api/canvases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      })
      const data = await res.json()
      await loadCanvases()
      setActiveId(data.id)
    } catch {}
  }

  const handleRename = async (id, name) => {
    if (!name?.trim()) return
    await fetch(`/api/canvases/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    })
    loadCanvases()
  }

  const handleDelete = async (id) => {
    await fetch(`/api/canvases/${id}`, { method: 'DELETE' })
    if (activeId === id) setActiveId('default')
    loadCanvases()
  }

  if (!user) return <LoginScreen onLogin={handleLogin} />

  return (
    <div className="app">
      <Sidebar
        canvases={canvases}
        activeId={activeId}
        onSelect={handleSelect}
        onCreate={handleCreate}
        onRename={handleRename}
        onDelete={handleDelete}
        user={user}
        onLogout={handleLogout}
      />
      <main className="main">
        <CanvasView key={activeId} canvasId={activeId} />
      </main>
    </div>
  )
}
