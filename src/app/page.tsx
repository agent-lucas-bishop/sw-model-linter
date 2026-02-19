"use client";

import { useState, useCallback, useRef } from "react";
import { analyzeFile, resultsToCSV, type AnalysisResult, type Severity } from "@/lib/analyzer";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";

function scoreColor(score: number) {
  if (score >= 80) return "text-emerald-400";
  if (score >= 60) return "text-yellow-400";
  if (score >= 40) return "text-orange-400";
  return "text-red-400";
}

function scoreProgressColor(score: number) {
  if (score >= 80) return "bg-emerald-500";
  if (score >= 60) return "bg-yellow-500";
  if (score >= 40) return "bg-orange-500";
  return "bg-red-500";
}

function severityBadge(severity: Severity) {
  const map: Record<Severity, { variant: "destructive" | "default" | "secondary" | "outline"; label: string }> = {
    error: { variant: "destructive", label: "Error" },
    warning: { variant: "default", label: "Warning" },
    info: { variant: "secondary", label: "Info" },
    pass: { variant: "outline", label: "Pass" },
  };
  const { variant, label } = map[severity];
  return <Badge variant={variant}>{label}</Badge>;
}

function severityIcon(severity: Severity) {
  const map: Record<Severity, string> = {
    error: "🔴", warning: "🟡", info: "🔵", pass: "✅",
  };
  return map[severity];
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

type SortKey = "fileName" | "healthScore" | "fileSize" | "fileType";

export default function Home() {
  const [results, setResults] = useState<AnalysisResult[]>([]);
  const [selected, setSelected] = useState<AnalysisResult | null>(null);
  const [dragging, setDragging] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>("healthScore");
  const [sortAsc, setSortAsc] = useState(true);
  const fileInput = useRef<HTMLInputElement>(null);

  const processFiles = useCallback(async (files: FileList | File[]) => {
    const newResults: AnalysisResult[] = [];
    for (const file of Array.from(files)) {
      const ext = file.name.toLowerCase().split(".").pop();
      if (!["sldprt", "sldasm", "slddrw"].includes(ext || "")) continue;
      const buf = await file.arrayBuffer();
      newResults.push(analyzeFile(buf, file.name));
    }
    setResults((prev) => [...prev, ...newResults]);
    if (newResults.length === 1) setSelected(newResults[0]);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files.length) processFiles(e.dataTransfer.files);
  }, [processFiles]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc(!sortAsc);
    else { setSortKey(key); setSortAsc(key === "healthScore"); }
  };

  const sorted = [...results].sort((a, b) => {
    const v = sortKey === "fileName" ? a.fileName.localeCompare(b.fileName)
      : sortKey === "fileType" ? a.fileType.localeCompare(b.fileType)
      : (a[sortKey] as number) - (b[sortKey] as number);
    return sortAsc ? v : -v;
  });

  const exportCSV = () => {
    const csv = resultsToCSV(results);
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "sw-model-lint-results.csv"; a.click();
    URL.revokeObjectURL(url);
  };

  const issueCount = (r: AnalysisResult) => r.findings.filter((f) => f.severity !== "pass").length;
  const avgScore = results.length ? Math.round(results.reduce((s, r) => s + r.healthScore, 0) / results.length) : 0;

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100">
      {/* Header */}
      <div className="border-b border-zinc-800 bg-zinc-900/50">
        <div className="max-w-7xl mx-auto px-8 py-6 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">SolidWorks Model Health Linter</h1>
            <p className="text-zinc-400 mt-1">Analyze .sldprt / .sldasm / .slddrw files for best practices — 100% client-side</p>
          </div>
          {results.length > 0 && (
            <div className="flex gap-3">
              <Button variant="outline" onClick={exportCSV}>Export CSV</Button>
              <Button variant="destructive" onClick={() => { setResults([]); setSelected(null); }}>Clear All</Button>
            </div>
          )}
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-8 py-8 space-y-8">
        {/* Drop Zone */}
        <div
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          onClick={() => fileInput.current?.click()}
          className={`border-2 border-dashed rounded-xl p-12 text-center cursor-pointer transition-all ${
            dragging ? "border-blue-500 bg-blue-500/10" : "border-zinc-700 hover:border-zinc-500 bg-zinc-900/30"
          }`}
        >
          <input
            ref={fileInput}
            type="file"
            multiple
            accept=".sldprt,.sldasm,.slddrw"
            className="hidden"
            onChange={(e) => e.target.files && processFiles(e.target.files)}
          />
          <div className="text-4xl mb-4">📁</div>
          <p className="text-lg font-medium">Drop SolidWorks files here or click to browse</p>
          <p className="text-zinc-500 mt-2">.sldprt, .sldasm, .slddrw — files never leave your browser</p>
        </div>

        {/* Summary Stats */}
        {results.length > 1 && (
          <div className="grid grid-cols-4 gap-4">
            <Card className="bg-zinc-900 border-zinc-800">
              <CardContent className="pt-6 text-center">
                <div className="text-3xl font-bold">{results.length}</div>
                <div className="text-zinc-400 text-sm mt-1">Files Analyzed</div>
              </CardContent>
            </Card>
            <Card className="bg-zinc-900 border-zinc-800">
              <CardContent className="pt-6 text-center">
                <div className={`text-3xl font-bold ${scoreColor(avgScore)}`}>{avgScore}</div>
                <div className="text-zinc-400 text-sm mt-1">Average Score</div>
              </CardContent>
            </Card>
            <Card className="bg-zinc-900 border-zinc-800">
              <CardContent className="pt-6 text-center">
                <div className="text-3xl font-bold text-red-400">
                  {results.filter((r) => r.healthScore < 60).length}
                </div>
                <div className="text-zinc-400 text-sm mt-1">Need Attention</div>
              </CardContent>
            </Card>
            <Card className="bg-zinc-900 border-zinc-800">
              <CardContent className="pt-6 text-center">
                <div className="text-3xl font-bold">
                  {formatSize(results.reduce((s, r) => s + r.fileSize, 0))}
                </div>
                <div className="text-zinc-400 text-sm mt-1">Total Size</div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Results Table (batch) */}
        {results.length > 1 && (
          <Card className="bg-zinc-900 border-zinc-800">
            <CardHeader>
              <CardTitle>Batch Results</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow className="border-zinc-800 hover:bg-zinc-800/50">
                    <TableHead className="cursor-pointer" onClick={() => handleSort("fileName")}>
                      File {sortKey === "fileName" ? (sortAsc ? "↑" : "↓") : ""}
                    </TableHead>
                    <TableHead className="cursor-pointer" onClick={() => handleSort("fileType")}>
                      Type {sortKey === "fileType" ? (sortAsc ? "↑" : "↓") : ""}
                    </TableHead>
                    <TableHead className="cursor-pointer" onClick={() => handleSort("fileSize")}>
                      Size {sortKey === "fileSize" ? (sortAsc ? "↑" : "↓") : ""}
                    </TableHead>
                    <TableHead className="cursor-pointer" onClick={() => handleSort("healthScore")}>
                      Score {sortKey === "healthScore" ? (sortAsc ? "↑" : "↓") : ""}
                    </TableHead>
                    <TableHead>Issues</TableHead>
                    <TableHead></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sorted.map((r, i) => (
                    <TableRow key={i} className="border-zinc-800 hover:bg-zinc-800/50 cursor-pointer" onClick={() => setSelected(r)}>
                      <TableCell className="font-mono text-sm">{r.fileName}</TableCell>
                      <TableCell><Badge variant="outline">{r.fileType}</Badge></TableCell>
                      <TableCell>{formatSize(r.fileSize)}</TableCell>
                      <TableCell>
                        <span className={`font-bold ${scoreColor(r.healthScore)}`}>{r.healthScore}</span>
                      </TableCell>
                      <TableCell>
                        {issueCount(r) > 0 ? (
                          <Badge variant="destructive">{issueCount(r)}</Badge>
                        ) : (
                          <Badge variant="outline" className="text-emerald-400 border-emerald-400">Clean</Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        <Button variant="ghost" size="sm" onClick={() => setSelected(r)}>Details →</Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}

        {/* Single Result Detail */}
        {selected && (
          <div className="space-y-6">
            {results.length > 1 && (
              <Button variant="ghost" onClick={() => setSelected(null)}>← Back to list</Button>
            )}

            {/* Score Card */}
            <Card className="bg-zinc-900 border-zinc-800">
              <CardContent className="pt-8 pb-8">
                <div className="flex items-center gap-8">
                  <div className="text-center min-w-[120px]">
                    <div className={`text-6xl font-bold ${scoreColor(selected.healthScore)}`}>
                      {selected.healthScore}
                    </div>
                    <div className="text-zinc-400 mt-2">Health Score</div>
                  </div>
                  <div className="flex-1 space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="text-xl font-semibold font-mono">{selected.fileName}</h2>
                      <Badge variant="outline">{selected.fileType}</Badge>
                    </div>
                    <div className="relative h-3 rounded-full bg-zinc-800 overflow-hidden">
                      <div
                        className={`absolute inset-y-0 left-0 rounded-full transition-all ${scoreProgressColor(selected.healthScore)}`}
                        style={{ width: `${selected.healthScore}%` }}
                      />
                    </div>
                    <div className="grid grid-cols-4 gap-4 text-sm text-zinc-400">
                      <div><span className="text-zinc-100 font-medium">{formatSize(selected.fileSize)}</span> size</div>
                      <div><span className="text-zinc-100 font-medium">{selected.stats.totalStreams}</span> streams</div>
                      <div><span className="text-zinc-100 font-medium">{selected.stats.configCount}</span> configs</div>
                      <div><span className="text-zinc-100 font-medium">{selected.stats.oleObjectCount}</span> OLE objects</div>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Findings */}
            <Card className="bg-zinc-900 border-zinc-800">
              <CardHeader>
                <CardTitle>Lint Findings</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {selected.findings.filter((f) => f.severity !== "pass").length === 0 && (
                  <div className="text-center py-8 text-emerald-400">
                    <div className="text-4xl mb-2">✅</div>
                    <p className="text-lg font-medium">All checks passed!</p>
                    <p className="text-zinc-400 mt-1">No issues detected in this file.</p>
                  </div>
                )}
                {selected.findings
                  .sort((a, b) => {
                    const order: Record<Severity, number> = { error: 0, warning: 1, info: 2, pass: 3 };
                    return order[a.severity] - order[b.severity];
                  })
                  .filter((f) => f.severity !== "pass")
                  .map((f, i) => (
                    <div key={i} className="border border-zinc-800 rounded-lg p-6 space-y-3">
                      <div className="flex items-center gap-3">
                        <span className="text-xl">{severityIcon(f.severity)}</span>
                        {severityBadge(f.severity)}
                        <span className="font-semibold">{f.title}</span>
                        {f.points > 0 && <span className="text-zinc-500 text-sm ml-auto">-{f.points} pts</span>}
                      </div>
                      <p className="text-zinc-300">{f.detail}</p>
                      {f.recommendation && (
                        <div className="bg-zinc-800/50 rounded-md p-4">
                          <p className="text-sm font-medium text-blue-400 mb-1">💡 Recommendation</p>
                          <p className="text-sm text-zinc-300">{f.recommendation}</p>
                        </div>
                      )}
                      {f.impact && (
                        <p className="text-xs text-zinc-500">Impact: {f.impact}</p>
                      )}
                    </div>
                  ))}

                {/* Passed checks */}
                {selected.findings.filter((f) => f.severity === "pass").length > 0 && (
                  <div className="mt-6">
                    <h3 className="text-sm font-medium text-zinc-400 mb-3">Passed Checks</h3>
                    <div className="space-y-2">
                      {selected.findings.filter((f) => f.severity === "pass").map((f, i) => (
                        <div key={i} className="flex items-center gap-3 text-sm text-zinc-400 bg-zinc-800/30 rounded-md px-4 py-3">
                          <span>✅</span>
                          <span>{f.title}</span>
                          {f.detail && <span className="text-zinc-500 ml-auto">{f.detail}</span>}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Stream Breakdown */}
            <Card className="bg-zinc-900 border-zinc-800">
              <CardHeader>
                <CardTitle>Internal Stream Breakdown</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
                  {Object.entries(selected.stats.streamCategories).map(([cat, count]) => (
                    <div key={cat} className="bg-zinc-800/50 rounded-lg p-4 text-center">
                      <div className="text-2xl font-bold">{count}</div>
                      <div className="text-xs text-zinc-400 mt-1">{cat}</div>
                    </div>
                  ))}
                </div>
                {selected.stats.largestStream.name && (
                  <p className="text-sm text-zinc-400">
                    Largest stream: <span className="font-mono text-zinc-200">{selected.stats.largestStream.name}</span> ({formatSize(selected.stats.largestStream.size)})
                  </p>
                )}
              </CardContent>
            </Card>
          </div>
        )}

        {/* Empty state */}
        {results.length === 0 && (
          <div className="text-center py-16 text-zinc-500">
            <p className="text-lg">Drop files above to get started</p>
            <p className="mt-2 text-sm">Your files are analyzed entirely in the browser — nothing is uploaded</p>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="border-t border-zinc-800 mt-16">
        <div className="max-w-7xl mx-auto px-8 py-6 text-center text-zinc-500 text-sm">
          100% client-side analysis • Files never leave your browser • Built with Next.js + cfb
        </div>
      </div>
    </main>
  );
}
