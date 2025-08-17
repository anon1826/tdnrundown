"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Download, Upload, Plus, Trash2, Calendar, FileUp, PencilLine, ExternalLink, ChevronDown, ChevronUp, Lock, Mic, FileText, Video, User, Clock, List } from "lucide-react";
// Firebase SDK
import { initializeApp, getApps } from "firebase/app";
import { getStorage, ref as storageRef, uploadBytes, getDownloadURL } from "firebase/storage";
import { getAuth, signInAnonymously, onAuthStateChanged } from "firebase/auth";
import { getFirestore, doc, onSnapshot, setDoc, serverTimestamp, enableIndexedDbPersistence } from "firebase/firestore";

// Firebase Config (provided)
const firebaseConfig = {
  apiKey: "AIzaSyACCzXtStS0Pu-VcV-ZxJ6DFklCVuq5wJ0",
  authDomain: "tdnrundown.firebaseapp.com",
  projectId: "tdnrundown",
  storageBucket: "tdnrundown.firebasestorage.app",
  messagingSenderId: "539487197384",
  appId: "1:539487197384:web:8eafc8a8dd5372fe622dfd",
};

// Initialize (guard against double init in Fast Refresh)
const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
const storage = getStorage(app);
const auth = getAuth(app);
const db = getFirestore(app);
// enable offline persistence (ignore multi-tab conflicts)
enableIndexedDbPersistence(db).catch(() => {});

// ------------------------------
// Types
// ------------------------------
export type AssignmentType =
  | "Story"
  | "Graphic"
  | "Element"
  | "Technical"
  | "Editing/Post"
  | "Promo"
  | "PSA"
  | "Other";

export type Status = "Not Started" | "In Progress" | "Filming Done" | "Editing Done" | "Complete";
export type Priority = "Must Air" | "High" | "Normal" | "Backup";

export interface CommentItem {
  id: string;
  text: string;
  createdAt: string; // ISO
}

export interface Assignment {
  id: string;
  type: AssignmentType;
  title: string;
  brief: string;
  director: string; // from directors list
  location: string;
  team: string;
  reporter: string[];
  camera: string[];
  script: string[];
  editor: string[];
  graphics: string[];
  assets: string[]; // working links
  finalLink: string; // final delivery link (or object URL)
  reviewed: "Yes" | "No";
  reviewedAt?: string; // ISO timestamp
  priority: Priority;
  deadline?: string; // yyyy-mm-dd
  status: Status;
  notes: string;
  comments?: CommentItem[];
  published?: boolean; // visible on Rundown when true
}

interface AnchorSegment {
  id: string;
  time: string; // mm:ss
  speaker: "Anchor A" | "Anchor B" | "Both";
  topic: string;
  talkingPoints: string[]; // bullets
}

interface Meta {
  episode: string;
  recordDate?: string;
  airDate?: string;
  anchorA?: string;
  anchorB?: string;
  anchors?: AnchorSegment[];
}

interface DataLists {
  segmentTypes: AssignmentType[];
  statuses: Status[];
  priorities: Priority[];
  directors: string[]; // "Name (Role)"
  fullNames: string[]; // roster
  yesNo: ("Yes" | "No")[];
}

// ------------------------------
// Defaults (from roster)
// ------------------------------
const DEFAULT_FULLNAMES = [
  "Benjamin Barr","Mason Barr","Kaiden Bey","Lucas Broschard","Jackson Carr","Adam Castellanos-Marroquin",
  "Connor Clayton","Emiliano Cruz-Garcia","Dominic Dalessandro","Kale Disney","David Errington","Cole Espen",
  "Evan Goller","Jamal Gwaltney","Robert Johnson","Jayden Lewis","Dylan Marcasciano","Vienna Orlandini",
  "Jediel Perez","Lucas Poretto","Kodiak Reeder","Joshua Rivera","Kylin Roberts","Delaney Stiteler",
  "Brayden Sweeney","Eva Webster","Mackenzie Wimbish",
];

const DEFAULT_DIRECTORS = [
  "Lucas Broschard (Executive Director)",
  "David Errington (Assistant Executive Director)",
  "Cole Espen (Athletics Director)",
  "Emiliano Cruz-Garcia (Student Director)",
];

const DEFAULT_LISTS: DataLists = {
  segmentTypes: ["Story","Graphic","Element","Technical","Editing/Post","Promo","PSA","Other"],
  statuses: ["Not Started","In Progress","Filming Done","Editing Done","Complete"],
  priorities: ["Must Air","High","Normal","Backup"],
  directors: DEFAULT_DIRECTORS,
  fullNames: DEFAULT_FULLNAMES,
  yesNo: ["Yes","No"],
};

const DEFAULT_META: Meta = { episode: "", anchors: [] };

// ------------------------------
// Utils + Hooks
// ------------------------------
function uid() { return Math.random().toString(36).slice(2, 10); }
function clsx(...p: (string | false | null | undefined)[]) { return p.filter(Boolean).join(" "); }
function saveBlob(filename: string, data: BlobPart, type = "application/json") {
  const blob = new Blob([data], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename; a.click();
  URL.revokeObjectURL(a.href);
}

// Upload helper → Firebase Storage, returns a public download URL
async function uploadToStorage(file: File, folder = "finals") {
  const safe = file.name.replace(/[^a-z0-9._-]+/gi, "-");
  const key = `${folder}/${Date.now()}-${safe}`;
  const r = storageRef(storage, key);
  await uploadBytes(r, file);
  return await getDownloadURL(r);
}

// Cross-platform line splitter (handles CRLF and blank lines)
function splitLines(s: string) {
  return s.split(/\r?\n+/).map(t => t.trim()).filter(Boolean);
}

// mm:ss normalizer (returns null if invalid)
function toMMSS(s: string): string | null {
  const m = s.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const mm = String(parseInt(m[1], 10)).padStart(2, "0");
  const ss = Math.min(59, Math.max(0, parseInt(m[2], 10)));
  return `${mm}:${String(ss).padStart(2, "0")}`;
}

// localStorage hook (SSR-safe)
function useLocalStorage<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    if (typeof window === "undefined") return initial as T;
    try { const raw = window.localStorage.getItem(key); return raw ? (JSON.parse(raw) as T) : initial; } catch { return initial; }
  });
  useEffect(() => { try { if (typeof window !== "undefined") window.localStorage.setItem(key, JSON.stringify(value)); } catch {} }, [key, value]);
  return [value, setValue] as const;
}

// Wait for Firebase Auth anonymous session; returns true when a user is present
function useAuthReady() {
  const [authed, setAuthed] = useState(false);
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (u) => {
      if (!u) {
        try { await signInAnonymously(auth); setAuthed(true); }
        catch (e) { console.error("anon auth failed", e); setAuthed(false); }
      } else {
        setAuthed(true);
      }
    });
    return unsub;
  }, []);
  return authed;
}

// Firestore <-> React state sync for a single field in a document
function useFirestoreField<T>(docPath: string, field: string, localKey: string, initial: T, canWrite: boolean) {
  const [state, setState] = useLocalStorage<T>(localKey, initial);
  const pendingRef = React.useRef<string | null>(null);
  const [ready, setReady] = useState(false);

  // subscribe to the doc and pull just the field
  useEffect(() => {
    const ref = doc(db, docPath);
    const unsub = onSnapshot(ref, { includeMetadataChanges: true }, (snap) => {
      const data = snap.data();
      const cloud = (data ? (data as any)[field] : undefined) as T | undefined;
      if (cloud !== undefined) {
        const incoming = JSON.stringify(cloud);
        if (incoming !== pendingRef.current) setState(cloud);
      } else if (canWrite) {
        // seed doc field on first run (only if we can write)
        setDoc(ref, { [field]: state, [field+"UpdatedAt"]: serverTimestamp() }, { merge: true }).catch(console.error);
      }
      setReady(true);
    });
    return unsub;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docPath, field, canWrite]);

  // debounce writes after local changes
  const write = useMemo(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    return (val: T) => {
      if (!ready || !canWrite) return;
      clearTimeout(t);
      pendingRef.current = JSON.stringify(val);
      t = setTimeout(() => setDoc(doc(db, docPath), { [field]: val, [field+"UpdatedAt"]: serverTimestamp() }, { merge: true }).catch(console.error), 100);
    };
  }, [docPath, field, ready, canWrite]);

  useEffect(() => { write(state); }, [state, write]);

  return [state, setState] as const;
}

// status → color tiers
function statusTone(s: Status) {
  if (s === "Complete") return "complete" as const; // green
  if (s === "In Progress" || s === "Filming Done" || s === "Editing Done") return "progress" as const; // yellow
  return "notdone" as const; // red (Not Started or anything else)
}

const toneBg: Record<ReturnType<typeof statusTone>, string> = {
  complete: "bg-green-50 border-green-400",
  progress: "bg-amber-50 border-amber-400",
  notdone: "bg-rose-50 border-rose-400",
};

// Priority rank constant (outside component to satisfy react-hooks exhaustive-deps)
const PRIORITY_RANK: Record<Priority, number> = { "Must Air":0, High:1, Normal:2, Backup:3 };

// ------------------------------
// MULTISELECT (checkbox list)
// ------------------------------
function MultiSelect({ options, value, onChange, placeholder }: { options: string[]; value: string[]; onChange: (v: string[]) => void; placeholder?: string; }) {
  const [open, setOpen] = useState(false);
  const selected = new Set(value);
  return (
    <div className="relative">
      <div className={clsx("min-h-[2.5rem] w-full rounded-xl border px-3 py-2 text-sm flex flex-wrap items-center gap-1 cursor-pointer bg-white", value.length===0 && "text-muted-foreground")} onClick={() => setOpen((v)=>!v)}>
        {value.length===0 ? <span>{placeholder || "Select"}</span> : value.map((v)=>(<Badge key={v} variant="secondary" className="rounded-xl">{v}</Badge>))}
      </div>
      {open ? (
        <Card className="absolute z-50 mt-2 w-[22rem] max-h-72 overflow-auto shadow-xl">
          <CardHeader className="py-2">
            <Input placeholder="Search..." className="h-9 rounded-xl" onChange={(e)=>{
              const q=e.target.value.toLowerCase();
              const items = Array.from(document.querySelectorAll<HTMLDivElement>("[data-ms-opt]"));
              items.forEach(el=>{const t=(el.getAttribute("data-ms-opt")||"").toLowerCase(); el.style.display=t.includes(q)?"flex":"none";});
            }} />
          </CardHeader>
          <CardContent className="flex flex-col gap-1 py-2">
            {options.map((opt)=> (
              <div key={opt} data-ms-opt={opt} className="flex items-center gap-2 px-2 py-1 hover:bg-muted rounded-lg" onClick={(e)=>{e.stopPropagation(); const next=new Set(selected); next.has(opt)?next.delete(opt):next.add(opt); onChange(Array.from(next));}}>
                <Checkbox checked={selected.has(opt)} />
                <span className="text-sm">{opt}</span>
              </div>
            ))}
            <div className="pt-2 flex justify-end gap-2">
              <Button variant="outline" className="rounded-xl" onClick={()=>onChange([])}>Clear</Button>
              <Button className="rounded-xl" onClick={()=>setOpen(false)}>Done</Button>
            </div>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

// ------------------------------
// ROLE BADGES + EDITORS
// ------------------------------
function PrettyRoleBadges({ a }: { a: Assignment }) {
  // Intentionally exclude Director from this row so it doesn't look like part of the same student team
  return (
    <div className="mt-2 flex flex-wrap gap-2 text-xs">
      {a.reporter.length>0 && (
        <div className="flex items-center gap-1"><Mic className="h-3.5 w-3.5"/> {a.reporter.map(n=> <Badge key={"r-"+n} variant="secondary" className="rounded-full px-2 py-1">{n}</Badge>)}</div>
      )}
      {a.script.length>0 && (
        <div className="flex items-center gap-1"><FileText className="h-3.5 w-3.5"/> {a.script.map(n=> <Badge key={"s-"+n} variant="secondary" className="rounded-full px-2 py-1">{n}</Badge>)}</div>
      )}
      {a.camera.length>0 && (
        <div className="flex items-center gap-1"><Video className="h-3.5 w-3.5"/> {a.camera.map(n=> <Badge key={"c-"+n} variant="secondary" className="rounded-full px-2 py-1">{n}</Badge>)}</div>
      )}
    </div>
  );
}

function RolesDialog({ a, lists, onUpdate }: { a: Assignment; lists: DataLists; onUpdate: (patch: Partial<Assignment>) => void; }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="rounded-xl"><PencilLine className="h-4 w-4 mr-1"/>Edit roles</Button>
      </DialogTrigger>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Edit roles for: {a.title || "Untitled"}</DialogTitle>
          <DialogDescription>Select students for each role. Close the dialog to apply.</DialogDescription>
        </DialogHeader>
        <div className="grid md:grid-cols-2 gap-4">
          <div>
            <Label>Reporter(s)</Label>
            <MultiSelect options={lists.fullNames} value={a.reporter} onChange={(v)=>onUpdate({ reporter: v })} />
          </div>
          <div>
            <Label>Scriptwriter(s)</Label>
            <MultiSelect options={lists.fullNames} value={a.script} onChange={(v)=>onUpdate({ script: v })} />
          </div>
          <div>
            <Label>Camera Operator(s)</Label>
            <MultiSelect options={lists.fullNames} value={a.camera} onChange={(v)=>onUpdate({ camera: v })} />
          </div>
          <div>
            <Label>Editor(s)</Label>
            <MultiSelect options={lists.fullNames} value={a.editor} onChange={(v)=>onUpdate({ editor: v })} />
          </div>
          <div className="md:col-span-2">
            <Label>Graphic Designer(s)</Label>
            <MultiSelect options={lists.fullNames} value={a.graphics} onChange={(v)=>onUpdate({ graphics: v })} />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------
// ASSETS + UPLOAD dialogs
// ------------------------------
function AssetsDialog({ assets, onChange }: { assets: string[]; onChange: (v: string[]) => void; }) {
  const [txt, setTxt] = useState(assets.join("\n"));
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="rounded-xl">Assets ({assets.length})</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Assets (one URL per line)</DialogTitle></DialogHeader>
        <Textarea className="rounded-xl min-h-[200px]" value={txt} onChange={(e)=>setTxt(e.target.value)} />
        <div className="flex justify-end gap-2">
          <Button className="rounded-xl" onClick={()=>onChange(splitLines(txt))}>Save</Button>
        </div>
        {assets.length>0 && (
          <div className="mt-2 space-y-1 text-sm">
            {assets.map((u,i)=> (
              <a key={i} href={u} target="_blank" className="flex items-center gap-1 text-indigo-600 underline">
                <ExternalLink className="h-3 w-3"/> {u}
              </a>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function AssetsViewer({ assets }: { assets: string[] }) {
  if (assets.length===0) return <span className="text-xs text-muted-foreground">No assets</span>;
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="rounded-xl">Assets</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Assets</DialogTitle></DialogHeader>
        <div className="space-y-1 text-sm">
          {assets.map((u,i)=> (
            <a key={i} href={u} target="_blank" className="flex items-center gap-1 text-indigo-600 underline">
              <ExternalLink className="h-3 w-3"/> {u}
            </a>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function UploadDialog({ finalLink, reviewed, reviewedAt, onChange }: {
  finalLink: string; reviewed: "Yes"|"No"; reviewedAt?: string; onChange: (patch: { finalLink?: string; reviewed?: "Yes"|"No"; reviewedAt?: string; }) => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="rounded-xl">{busy ? "Uploading..." : "Upload"}</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Final Upload</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <Label>Final link</Label>
          <Input className="rounded-xl" value={finalLink} placeholder="https://..." onChange={(e)=>onChange({ finalLink: e.target.value })} />
          <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
            <FileUp className="h-4 w-4"/>
            <input type="file" className="hidden" onChange={async (e)=>{const f=e.target.files?.[0]; if(!f) return; setBusy(true); try { const url = await uploadToStorage(f, "finals"); onChange({ finalLink: url, reviewedAt: new Date().toISOString() }); } finally { setBusy(false); }}} />
            or upload a file to Firebase Storage
          </label>
          <div>
            <Label>Reviewed</Label>
            <Select value={reviewed} onValueChange={(v)=>onChange({ reviewed: v as "Yes"|"No", reviewedAt: v==="Yes"? new Date().toISOString(): reviewedAt })}>
              <SelectTrigger className="rounded-xl"><SelectValue/></SelectTrigger>
              <SelectContent>
                <SelectItem value="Yes">Yes</SelectItem>
                <SelectItem value="No">No</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Reviewed at</Label>
            <Input type="datetime-local" className="rounded-xl" value={reviewedAt? reviewedAt.slice(0,16):""} onChange={(e)=>onChange({ reviewedAt: e.target.value? new Date(e.target.value).toISOString(): undefined })} />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function StudentUploadDialog({ finalLink, onChange }: { finalLink: string; onChange: (patch: { finalLink?: string }) => void; }) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="rounded-xl">{busy ? "Uploading..." : "Upload Final"}</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Upload Final</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <Label>Final link</Label>
          <Input className="rounded-xl" value={finalLink} placeholder="https://..." onChange={(e)=>onChange({ finalLink: e.target.value })} />
          <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
            <FileUp className="h-4 w-4"/>
            <input type="file" className="hidden" onChange={async (e)=>{const f=e.target.files?.[0]; if(!f) return; setBusy(true); try { const url = await uploadToStorage(f, "finals"); onChange({ finalLink: url }); } finally { setBusy(false); }}} />
            or upload a file to Firebase Storage
          </label>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------
// EPISODE – display (Rundown) & editor (Director)
// ------------------------------
function EpisodeBanner({ meta }: { meta: Meta }) {
  return (
    <Card className="mb-4">
      <CardContent className="pt-6">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Badge variant="secondary" className="rounded-xl">Episode #{meta.episode || "—"}</Badge>
          <Badge variant="secondary" className="rounded-xl">Anchor A: {meta.anchorA || "—"}</Badge>
          <Badge variant="secondary" className="rounded-xl">Anchor B: {meta.anchorB || "—"}</Badge>
          <Badge variant="secondary" className="rounded-xl flex items-center gap-1"><Calendar className="h-3 w-3"/>Record: {meta.recordDate || "—"}</Badge>
          <Badge variant="secondary" className="rounded-xl flex items-center gap-1"><Calendar className="h-3 w-3"/>Air: {meta.airDate || "—"}</Badge>
        </div>
      </CardContent>
    </Card>
  );
}

function EpisodeEditor({ meta, setMeta, roster }: { meta: Meta; setMeta: (m: Meta) => void; roster: string[]; }) {
  return (
    <Card className="mb-6">
      <CardHeader><CardTitle>Episode Details</CardTitle></CardHeader>
      <CardContent className="grid md:grid-cols-12 gap-4">
        <div className="md:col-span-3"><Label>Episode Number</Label><Input className="rounded-xl" value={meta.episode} onChange={(e)=>setMeta({ ...meta, episode: e.target.value })} /></div>
        <div className="md:col-span-3"><Label>Record Date</Label><Input type="date" className="rounded-xl" value={meta.recordDate||""} onChange={(e)=>setMeta({ ...meta, recordDate: e.target.value })} /></div>
        <div className="md:col-span-3"><Label>Air Date</Label><Input type="date" className="rounded-xl" value={meta.airDate||""} onChange={(e)=>setMeta({ ...meta, airDate: e.target.value })} /></div>
        <div className="md:col-span-3"><Label>Anchor A</Label>
          <Select value={meta.anchorA} onValueChange={(v)=>setMeta({ ...meta, anchorA: v })}>
            <SelectTrigger className="rounded-xl"><SelectValue placeholder="Select"/></SelectTrigger>
            <SelectContent>{roster.map((n)=>(<SelectItem key={n} value={n}>{n}</SelectItem>))}</SelectContent>
          </Select>
        </div>
        <div className="md:col-span-3"><Label>Anchor B</Label>
          <Select value={meta.anchorB} onValueChange={(v)=>setMeta({ ...meta, anchorB: v })}>
            <SelectTrigger className="rounded-xl"><SelectValue placeholder="Select"/></SelectTrigger>
            <SelectContent>{roster.map((n)=>(<SelectItem key={n} value={n}>{n}</SelectItem>))}</SelectContent>
          </Select>
        </div>
      </CardContent>
    </Card>
  );
}

// ------------------------------
// ANCHOR ELEMENTS
// ------------------------------
function AnchorTimeline({ anchors }: { anchors: AnchorSegment[]; }) {
  if (!anchors || anchors.length===0) return null;
  const sorted = [...anchors].sort((a,b)=> (a.time||"").localeCompare(b.time||""));
  return (
    <Card className="mb-4">
      <CardHeader><CardTitle className="text-base flex items-center gap-2"><List className="h-4 w-4"/>Anchor Script Timeline</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {sorted.map(seg => (
          <div key={seg.id} className="grid md:grid-cols-[5rem,10rem,1fr] gap-3 items-start">
            <div className="text-xs flex items-center gap-1 text-slate-600"><Clock className="h-3.5 w-3.5"/>{seg.time}</div>
            <div>
              <Badge variant="secondary" className="rounded-full px-2 py-1">{seg.speaker}</Badge>
            </div>
            <div>
              <div className="font-medium">{seg.topic}</div>
              {seg.talkingPoints?.length>0 && (
                <ul className="list-disc ml-5 text-sm mt-1">
                  {seg.talkingPoints.map((p,i)=>(<li key={i}>{p}</li>))}
                </ul>
              )}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function AnchorEditor({ anchors, setAnchors }: { anchors: AnchorSegment[]; setAnchors: (a: AnchorSegment[]) => void; }) {
  const [topic, setTopic] = useState("");
  const [time, setTime] = useState("");
  const [speaker, setSpeaker] = useState<AnchorSegment["speaker"]>("Both");
  const [points, setPoints] = useState("");

  const add = () => {
    if (!topic.trim()) return;
    const t = toMMSS(time || "00:00");
    const talkingPoints = splitLines(points);
    setAnchors([...(anchors||[]), { id: uid(), time: t || "00:00", speaker, topic: topic.trim(), talkingPoints }]);
    setTopic(""); setTime(""); setSpeaker("Both"); setPoints("");
  };

  return (
    <Card className="mb-6">
      <CardHeader><CardTitle>Anchor Elements</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <div className="grid md:grid-cols-12 gap-3">
          <div className="md:col-span-2"><Label>Time (mm:ss)</Label><Input className="rounded-xl" placeholder="00:00" value={time} onChange={(e)=>setTime(e.target.value)} /></div>
          <div className="md:col-span-3"><Label>Speaker</Label>
            <Select value={speaker} onValueChange={(v)=>setSpeaker(v as AnchorSegment["speaker"])}>
              <SelectTrigger className="rounded-xl"><SelectValue/></SelectTrigger>
              <SelectContent>
                <SelectItem value="Anchor A">Anchor A</SelectItem>
                <SelectItem value="Anchor B">Anchor B</SelectItem>
                <SelectItem value="Both">Both</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="md:col-span-7"><Label>Topic</Label><Input className="rounded-xl" value={topic} onChange={(e)=>setTopic(e.target.value)} /></div>
        </div>
        <div>
          <Label>Talking Points (one per line)</Label>
          <Textarea className="rounded-xl" placeholder={"Welcome back message\nNew policy note\nSports tease"} value={points} onChange={(e)=>setPoints(e.target.value)} />
        </div>
        <div className="flex justify-end gap-2">
          <Button className="rounded-xl" onClick={add}>Add Anchor Element</Button>
        </div>
        {anchors?.length>0 ? (
          <div className="mt-4">
            <div className="text-sm text-muted-foreground mb-2">Current elements</div>
            {anchors.map((seg, idx)=> (
              <Card key={seg.id} className="mb-2">
                <CardContent className="py-3 text-sm flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <span className="text-slate-600 text-xs"><Clock className="inline h-3.5 w-3.5 mr-1"/>{seg.time}</span>
                    <Badge variant="secondary" className="rounded-full px-2 py-1">{seg.speaker}</Badge>
                    <span className="font-medium">{seg.topic}</span>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" className="rounded-xl" onClick={()=>{
                      const copy=[...anchors]; copy.splice(idx,1); setAnchors(copy);
                    }}>Remove</Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

// ------------------------------
// SUMMARY CARD – Horizontal (Rundown) with student edits
// ------------------------------
function SummaryCard({ a, onUpdate }: { a: Assignment; onUpdate: (patch: Partial<Assignment>) => void; }) {
  const [open, setOpen] = useState(false);
  const [commentText, setCommentText] = useState("");
  const tone = statusTone(a.status);

  const addComment = () => {
    const t = commentText.trim();
    if (!t) return;
    const next = [...(a.comments||[]), { id: uid(), text: t, createdAt: new Date().toISOString() }];
    onUpdate({ comments: next });
    setCommentText("");
  };

  return (
    <Card className={clsx("border-l-4", toneBg[tone])}>
      <CardContent className="p-4">
        <div className="flex items-start gap-4">
          {/* Left: Main content */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold truncate">{a.title || <span className="text-muted-foreground">Untitled</span>}</h3>
              <div className="flex items-center gap-2 shrink-0">
                <Badge variant="secondary" className="rounded-full px-2 py-1">{a.type}</Badge>
                {/* Status editable by students */}
                <Select value={a.status} onValueChange={(v)=>onUpdate({ status: v as Status })}>
                  <SelectTrigger className="rounded-full h-7 px-3 text-xs"><SelectValue/></SelectTrigger>
                  <SelectContent>{(["Not Started","In Progress","Filming Done","Editing Done","Complete"] as const).map(s=>(<SelectItem key={s} value={s}>{s}</SelectItem>))}</SelectContent>
                </Select>
                {a.deadline && (
                  <span className="inline-flex items-center gap-1 text-xs text-slate-600"><Calendar className="h-3.5 w-3.5"/>{a.deadline}</span>
                )}
              </div>
            </div>
            {a.brief && <p className="text-sm text-slate-700 mt-1 line-clamp-2">{a.brief}</p>}
            <PrettyRoleBadges a={a} />
          </div>

          {/* Right: Quick facts & actions */}
          <div className="w-80 shrink-0">
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="text-slate-500">Director in Charge</div>
              <div className="font-medium truncate flex items-center gap-1"><User className="h-3.5 w-3.5"/> {a.director || "—"}</div>
              <div className="text-slate-500">Location</div>
              <div className="font-medium truncate">{a.location || "—"}</div>
              <div className="text-slate-500">Priority</div>
              <div className="font-medium">{a.priority}</div>
            </div>
            <div className="mt-3 flex gap-2 justify-end">
              <AssetsViewer assets={a.assets} />
              <StudentUploadDialog finalLink={a.finalLink} onChange={(patch)=>onUpdate(patch)} />
              <Button
                variant="default"
                onClick={()=>setOpen(v=>!v)}
                className="rounded-xl font-semibold"
                aria-expanded={open}
                aria-controls={`details-${a.id}`}
              >
                {open ? (<span className="inline-flex items-center"><ChevronUp className="h-4 w-4 mr-1"/>Hide Assignment Details</span>) : (<span className="inline-flex items-center"><ChevronDown className="h-4 w-4 mr-1"/>Show Assignment Details</span>)}
              </Button>
            </div>
          </div>
        </div>

        {open ? (
          <div id={`details-${a.id}`} className="pt-4 mt-4 border-t text-sm">
            {/* Team & Roles */}
            <div className="mb-3">
              <div className="font-medium mb-2">Team & Roles</div>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-2">
                <div><span className="text-muted-foreground">Reporter:</span> {a.reporter.length? a.reporter.map((n,i)=> <Badge key={`r-${i}`} variant="secondary" className="ml-1 rounded-full px-2 py-1">{n}</Badge>) : " —"}</div>
                <div><span className="text-muted-foreground">Scriptwriter:</span> {a.script.length? a.script.map((n,i)=> <Badge key={`s-${i}`} variant="secondary" className="ml-1 rounded-full px-2 py-1">{n}</Badge>) : " —"}</div>
                <div><span className="text-muted-foreground">Camera:</span> {a.camera.length? a.camera.map((n,i)=> <Badge key={`c-${i}`} variant="secondary" className="ml-1 rounded-full px-2 py-1">{n}</Badge>) : " —"}</div>
                <div><span className="text-muted-foreground">Editor:</span> {a.editor.length? a.editor.map((n,i)=> <Badge key={`e-${i}`} variant="secondary" className="ml-1 rounded-full px-2 py-1">{n}</Badge>) : " —"}</div>
                <div><span className="text-muted-foreground">Graphics:</span> {a.graphics.length? a.graphics.map((n,i)=> <Badge key={`g-${i}`} variant="secondary" className="ml-1 rounded-full px-2 py-1">{n}</Badge>) : " —"}</div>
                <div><span className="text-muted-foreground">Team Name:</span> <span className="ml-1 font-medium">{a.team || "—"}</span></div>
              </div>
            </div>

            {/* Quick meta */}
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
              <div><span className="text-muted-foreground">Director in Charge:</span> <span className="font-medium">{a.director || "—"}</span></div>
              <div><span className="text-muted-foreground">Status:</span> {a.status}</div>
              <div><span className="text-muted-foreground">Deadline:</span> {a.deadline || "—"}</div>
              <div><span className="text-muted-foreground">Location:</span> {a.location || "—"}</div>
              <div><span className="text-muted-foreground">Priority:</span> {a.priority}</div>
            </div>

            {/* Comments */}
            <div className="mt-4">
              <div className="font-medium mb-1">Comments</div>
              <div className="space-y-2 max-h-40 overflow-auto pr-1">
                {(a.comments||[]).map((c)=> (
                  <div key={c.id} className="text-xs p-2 rounded-lg bg-slate-100 flex items-start gap-2">
                    <span className="text-slate-500">{new Date(c.createdAt).toLocaleString()}</span>
                    <span className="text-slate-700">{c.text}</span>
                  </div>
                ))}
                {(!a.comments || a.comments.length===0) && <div className="text-xs text-muted-foreground">No comments yet.</div>}
              </div>
              <div className="mt-2 flex gap-2">
                <Input className="rounded-xl" placeholder="Add a comment" value={commentText} onChange={(e)=>setCommentText(e.target.value)} />
                <Button className="rounded-xl" onClick={addComment}>Add</Button>
              </div>
            </div>

            {/* Assets list (read-only) */}
            {a.assets.length>0 ? (
              <div className="mt-4">
                <div className="font-medium mb-1">Assets</div>
                <ul className="list-disc ml-5 mt-1 space-y-1">
                  {a.assets.map((u,i)=> (<li key={i}><a href={u} target="_blank" className="text-indigo-600 underline">{u}</a></li>))}
                </ul>
              </div>
            ) : null}

            {a.finalLink ? (
              <div className="mt-2">
                <span className="text-muted-foreground">Final:</span> <a href={a.finalLink} target="_blank" className="text-indigo-600 underline">Open</a>
              </div>
            ) : null}

            {a.notes && (
              <div className="mt-2">
                <div className="font-medium mb-1">Notes</div>
                <p className="whitespace-pre-wrap mt-1">{a.notes}</p>
              </div>
            )}

          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

// ------------------------------
// DIRECTOR CARD (editable) – Send to Rundown / collapse
// ------------------------------
function DirectorCard({ a, lists, collapsed, onToggleCollapsed, onUpdate, onDelete, onSend }: {
  a: Assignment;
  lists: DataLists;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onUpdate: (patch: Partial<Assignment>) => void;
  onDelete: () => void;
  onSend: () => void;
}) {
  const tone = statusTone(a.status);
  return (
    <Card className={clsx("border-l-4", toneBg[tone])}>
      <CardHeader className="py-3">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-base">{a.title || "Untitled"}</CardTitle>
          <div className="flex items-center gap-2">
            {!a.published ? (
              <Button className="rounded-xl" onClick={onSend}>Send to Rundown</Button>
            ) : (
              <Badge variant="secondary" className="rounded-full px-2 py-1">Sent</Badge>
            )}
            <RolesDialog a={a} lists={lists} onUpdate={onUpdate} />
            <Button variant="outline" size="sm" className="rounded-xl" onClick={onToggleCollapsed}>{collapsed? "Edit" : "Collapse"}</Button>
            <Button variant="outline" size="sm" className="rounded-xl" onClick={onDelete}><Trash2 className="mr-1 h-4 w-4"/>Delete</Button>
          </div>
        </div>
      </CardHeader>

      {!collapsed && (
        <CardContent className="pt-0 space-y-5">
          <div className="grid md:grid-cols-12 gap-3">
            <div className="md:col-span-5">
              <Label>Title</Label>
              <Input className="rounded-xl" value={a.title} onChange={(e)=>onUpdate({ title: e.target.value })} />
            </div>
            <div className="md:col-span-3">
              <Label>Type</Label>
              <Select value={a.type} onValueChange={(v)=>onUpdate({ type: v as AssignmentType })}>
                <SelectTrigger className="rounded-xl"><SelectValue/></SelectTrigger>
                <SelectContent>{(["Story","Graphic","Element","Technical","Editing/Post","Promo","PSA","Other"] as const).map((t)=>(<SelectItem key={t} value={t}>{t}</SelectItem>))}</SelectContent>
              </Select>
            </div>
            <div className="md:col-span-2">
              <Label>Status</Label>
              <Select value={a.status} onValueChange={(v)=>onUpdate({ status: v as Status })}>
                <SelectTrigger className="rounded-xl"><SelectValue/></SelectTrigger>
                <SelectContent>{(["Not Started","In Progress","Filming Done","Editing Done","Complete"] as const).map((s)=>(<SelectItem key={s} value={s}>{s}</SelectItem>))}</SelectContent>
              </Select>
            </div>
            <div className="md:col-span-2">
              <Label>Priority</Label>
              <Select value={a.priority} onValueChange={(v)=>onUpdate({ priority: v as Priority })}>
                <SelectTrigger className="rounded-xl"><SelectValue/></SelectTrigger>
                <SelectContent>{(["Must Air","High","Normal","Backup"] as const).map((p)=>(<SelectItem key={p} value={p}>{p}</SelectItem>))}</SelectContent>
              </Select>
            </div>
          </div>

          <div>
            <Label>Brief</Label>
            <Textarea className="rounded-xl" value={a.brief} onChange={(e)=>onUpdate({ brief: e.target.value })} />
          </div>

          <div className="grid md:grid-cols-3 gap-3">
            <div>
              <Label>Director Responsible</Label>
              <Select value={a.director} onValueChange={(v)=>onUpdate({ director: v })}>
                <SelectTrigger className="rounded-xl"><SelectValue/></SelectTrigger>
                <SelectContent>{lists.directors.map((d)=>(<SelectItem key={d} value={d}>{d}</SelectItem>))}</SelectContent>
              </Select>
            </div>
            <div>
              <Label>Location</Label>
              <Input className="rounded-xl" value={a.location} onChange={(e)=>onUpdate({ location: e.target.value })} />
            </div>
            <div>
              <Label>Deadline</Label>
              <Input type="date" className="rounded-xl" value={a.deadline||""} onChange={(e)=>onUpdate({ deadline: e.target.value })} />
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-3">
            <div>
              <Label>Reporter(s)</Label>
              <MultiSelect options={lists.fullNames} value={a.reporter} onChange={(v)=>onUpdate({ reporter: v })} />
            </div>
            <div>
              <Label>Scriptwriter(s)</Label>
              <MultiSelect options={lists.fullNames} value={a.script} onChange={(v)=>onUpdate({ script: v })} />
            </div>
            <div>
              <Label>Camera Operator(s)</Label>
              <MultiSelect options={lists.fullNames} value={a.camera} onChange={(v)=>onUpdate({ camera: v })} />
            </div>
            <div>
              <Label>Editor(s)</Label>
              <MultiSelect options={lists.fullNames} value={a.editor} onChange={(v)=>onUpdate({ editor: v })} />
            </div>
            <div className="md:col-span-2">
              <Label>Graphic Designer(s)</Label>
              <MultiSelect options={lists.fullNames} value={a.graphics} onChange={(v)=>onUpdate({ graphics: v })} />
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-3">
            <div>
              <Label>Assets</Label>
              <AssetsDialog assets={a.assets} onChange={(v)=>onUpdate({ assets: v })} />
            </div>
            <div>
              <Label>Upload (with review)</Label>
              <UploadDialog finalLink={a.finalLink} reviewed={a.reviewed} reviewedAt={a.reviewedAt} onChange={(patch)=>onUpdate(patch)} />
            </div>
          </div>

          <div>
            <Label>Notes / Props / Equipment</Label>
            <Textarea className="rounded-xl" value={a.notes} onChange={(e)=>onUpdate({ notes: e.target.value })} />
          </div>
        </CardContent>
      )}
    </Card>
  );
}

// ------------------------------
// Editable List (Settings)
// ------------------------------
function EditableList({ title, values, onChange, placeholder }: { title: string; values: string[]; onChange: (v: string[]) => void; placeholder?: string; }) {
  const [input, setInput] = useState("");
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">{title}</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-2">
        <div className="flex gap-2">
          <Input className="rounded-xl" placeholder={placeholder||"Add item"} value={input} onChange={(e)=>setInput(e.target.value)} />
          <Button className="rounded-xl" onClick={()=>{ if(!input.trim()) return; onChange([...values, input.trim()]); setInput(""); }}>Add</Button>
        </div>
        <div className="flex flex-wrap gap-2">
          {values.map((v,idx)=>(<Badge key={idx} variant="secondary" className="rounded-full px-2 py-1">{v}<button className="ml-2" onClick={()=>onChange(values.filter((_,i)=>i!==idx))}>×</button></Badge>))}
        </div>
      </CardContent>
    </Card>
  );
}

// ------------------------------
// MAIN APP
// ------------------------------
export default function DragonRundownApp() {
  const authed = useAuthReady();
  const [lists, setLists] = useFirestoreField<DataLists>("shows/current", "lists", "dsn:lists", DEFAULT_LISTS, authed);
  const [meta, setMeta] = useFirestoreField<Meta>("shows/current", "meta", "dsn:meta", DEFAULT_META, authed);
  const [rows, setRows] = useFirestoreField<Assignment[]>(
    "shows/current",
    "rows",
    "dsn:rows",
    [
      { id: uid(), type: "Story", title: "Welcome Back Dragons", brief: "Short welcome segment for first day.", director: DEFAULT_DIRECTORS[0] || "", location: "A-Hallway", team: "Team 1", reporter: [], camera: [], script: [], editor: [], graphics: [], assets: [], finalLink: "", reviewed: "No", priority: "Must Air", deadline: "", status: "Not Started", notes: "Tripod, wireless mic", published: true, comments: [] },
    ],
    authed
  );

  // sign in anonymously for Storage write access
  // Auth handled by useAuthReady();

  // password gate for Director tab
  const [unlocked, setUnlocked] = useState(false);
  const [pw, setPw] = useState("");

  // director collapse state (UI-only)
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());
  const toggleCollapsed = (id: string) => setCollapsedIds(prev=>{ const n=new Set(prev); n.has(id)? n.delete(id): n.add(id); return n; });

  const addRow = () => setRows((prev)=>[
    ...prev,
    { id: uid(), type: "Story", title: "", brief: "", director: DEFAULT_DIRECTORS[0]||"", location: "", team: "", reporter: [], camera: [], script: [], editor: [], graphics: [], assets: [], finalLink: "", reviewed: "No", priority: "Normal", deadline: "", status: "Not Started", notes: "", published: false, comments: [] }
  ]);

  const exportJSON = () => saveBlob(`dragon-rundown-${new Date().toISOString().slice(0,10)}.json`, JSON.stringify({ meta, lists, rows }, null, 2));
  const importJSON = (file: File) => { const r=new FileReader(); r.onload=()=>{ try{ const obj=JSON.parse(String(r.result)); if(obj.lists) setLists(obj.lists); if(obj.meta) setMeta(obj.meta); if(obj.rows) setRows(obj.rows);}catch{alert("Invalid JSON");}}; r.readAsText(file); };

  // sort: Must Air first, then High, then Normal, then Backup; within, by progress tier
  const rowsSorted = useMemo(()=>
    [...rows].sort((a,b)=>{
      const tA = statusTone(a.status), tB = statusTone(b.status);
      const sA = tA==="notdone"?0:tA==="progress"?1:2;
      const sB = tB==="notdone"?0:tB==="progress"?1:2;
      return PRIORITY_RANK[a.priority]-PRIORITY_RANK[b.priority] || sA - sB;
    })
  , [rows]);

  // ------------------------------
  // Runtime self-tests (do not remove)
  // ------------------------------
  useEffect(() => {
    // status mapping tests
    console.assert(statusTone("Complete") === "complete", "statusTone: Complete→complete");
    console.assert(statusTone("In Progress") === "progress", "statusTone: In Progress→progress");
    console.assert(statusTone("Not Started") === "notdone", "statusTone: Not Started→notdone");

    // splitLines tests
    const t1 = splitLines("a\n\nb\r\nc \n ");
    console.assert(JSON.stringify(t1) === JSON.stringify(["a","b","c"]), "splitLines trims & drops blanks");
    const t2 = splitLines(["u1","u2"].join("\n"));
    console.assert(JSON.stringify(t2) === JSON.stringify(["u1","u2"]), "splitLines round-trip assets");

    // toMMSS tests
    console.assert(toMMSS("0:00") === "00:00", "toMMSS pads minutes");
    console.assert(toMMSS("09:73") === "09:59", "toMMSS clamps seconds to 59");
    console.assert(toMMSS("x") === null, "toMMSS invalid returns null");
  }, []);

  const publishedRows = rowsSorted.filter(r=>r.published);

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-white">
      <div className="mx-auto max-w-[1200px] p-6">
        <header className="mb-3">
          <h1 className="text-2xl font-bold tracking-tight">Dragon Student News Rundown</h1>
        </header>
        {!authed && (
          <div className="bg-amber-100 text-amber-900 p-3 rounded-xl mb-3 text-sm">
            Sync is unavailable: Anonymous sign-in is not active on this browser or Firebase. Enable <b>Anonymous</b> in Firebase Auth and reload.
          </div>
        )}

        <Tabs defaultValue="rundown">
          <TabsList className="rounded-2xl">
            <TabsTrigger value="rundown">Rundown</TabsTrigger>
            <TabsTrigger value="director">Director</TabsTrigger>
          </TabsList>

          {/* RUNDOWN */}
          <TabsContent value="rundown" className="mt-4">
            <EpisodeBanner meta={meta} />
            <AnchorTimeline anchors={meta.anchors||[]} />
            <div className="space-y-4">
              {publishedRows.map((a)=> (
                <SummaryCard key={a.id} a={a} onUpdate={(patch)=>setRows((prev)=>prev.map((r)=>r.id===a.id? { ...r, ...patch }: r))} />
              ))}
              {publishedRows.length===0 && <div className="text-sm text-muted-foreground">No assignments published yet.</div>}
            </div>
          </TabsContent>

          {/* DIRECTOR */}
          <TabsContent value="director" className="mt-4">
            {!unlocked ? (
              <Card className="max-w-md">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2"><Lock className="h-5 w-5"/>Director Area</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <p className="text-sm text-muted-foreground">Enter password to manage episode details, anchor elements, and cards.</p>
                  <Input type="password" className="rounded-xl" placeholder="Password" value={pw} onChange={(e)=>setPw(e.target.value)} onKeyDown={(e)=>{ if(e.key==="Enter" && pw==="poperville") setUnlocked(true); }} />
                  <div className="flex gap-2">
                    <Button className="rounded-xl" onClick={()=> setUnlocked(pw === "poperville")}>Unlock</Button>
                  </div>
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-6">
                <EpisodeEditor meta={meta} setMeta={(m)=>setMeta(m)} roster={lists.fullNames} />
                <AnchorEditor anchors={meta.anchors||[]} setAnchors={(a)=>setMeta({ ...meta, anchors: a })} />

                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="outline" className="rounded-xl" onClick={addRow}><Plus className="mr-2 h-4 w-4"/>Add Card</Button>
                  <label className="inline-flex items-center gap-2 cursor-pointer rounded-xl border px-3 py-2">
                    <Upload className="h-4 w-4"/><span className="text-sm">Import</span>
                    <input type="file" className="hidden" accept="application/json" onChange={(e)=>{const f=e.target.files?.[0]; if(f) importJSON(f);}} />
                  </label>
                  <Button onClick={exportJSON} className="rounded-xl"><Download className="mr-2 h-4 w-4"/>Export</Button>
                </div>

                <div className="grid gap-4">
                  {rowsSorted.map((a)=> (
                    <DirectorCard
                      key={a.id}
                      a={a}
                      lists={lists}
                      collapsed={collapsedIds.has(a.id)}
                      onToggleCollapsed={()=>toggleCollapsed(a.id)}
                      onUpdate={(patch)=>setRows((prev)=>prev.map((r)=>r.id===a.id? { ...r, ...patch }: r))}
                      onDelete={()=>setRows((prev)=>prev.filter((r)=>r.id!==a.id))}
                      onSend={()=>{
                        setRows((prev)=>prev.map((r)=>r.id===a.id? { ...r, published: true }: r));
                        setCollapsedIds((prev)=>{ const n=new Set(prev); n.add(a.id); return n; });
                      }}
                    />
                  ))}
                </div>

                <div className="grid md:grid-cols-2 gap-4">
                  <EditableList title="Segment Types" values={lists.segmentTypes} onChange={(v)=>setLists({ ...lists, segmentTypes: v as AssignmentType[] })} />
                  <EditableList title="Statuses" values={lists.statuses} onChange={(v)=>setLists({ ...lists, statuses: v as Status[] })} />
                  <EditableList title="Priorities" values={lists.priorities} onChange={(v)=>setLists({ ...lists, priorities: v as Priority[] })} />
                  <EditableList title="Directors" values={lists.directors} onChange={(v)=>setLists({ ...lists, directors: v })} placeholder="Name (Role)" />
                  <EditableList title="Roster (Full Names)" values={lists.fullNames} onChange={(v)=>setLists({ ...lists, fullNames: v })} placeholder="First Last" />
                </div>
              </div>
            )}
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
