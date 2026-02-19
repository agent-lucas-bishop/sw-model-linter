import CFB from "cfb";

export type FileType = "part" | "assembly" | "drawing" | "unknown";
export type Severity = "error" | "warning" | "info" | "pass";

export interface LintFinding {
  id: string;
  severity: Severity;
  title: string;
  detail: string;
  recommendation: string;
  impact: string;
  points: number; // deducted from 100
}

export interface StreamInfo {
  name: string;
  size: number;
  category: string;
}

export interface AnalysisResult {
  fileName: string;
  fileSize: number;
  fileType: FileType;
  healthScore: number;
  findings: LintFinding[];
  streams: StreamInfo[];
  stats: {
    totalStreams: number;
    configCount: number;
    oleObjectCount: number;
    previewImageSize: number;
    hasDesignTable: boolean;
    has3DCC: boolean;
    largestStream: { name: string; size: number };
    streamCategories: Record<string, number>;
  };
}

function detectFileType(name: string): FileType {
  const ext = name.toLowerCase().split(".").pop();
  if (ext === "sldprt") return "part";
  if (ext === "sldasm") return "assembly";
  if (ext === "slddrw") return "drawing";
  return "unknown";
}

function categorizeStream(name: string): string {
  const n = name.toLowerCase();
  if (n.includes("preview") || n.includes("png") || n.includes("bitmap")) return "Preview";
  if (n.includes("config") || n.includes("configuration")) return "Configuration";
  if (n.includes("ole") || n.includes("object") || n.includes("package")) return "OLE Object";
  if (n.includes("feature") || n.includes("body") || n.includes("solid")) return "Geometry";
  if (n.includes("design") || n.includes("table") || n.includes("excel")) return "Design Table";
  if (n.includes("custom") || n.includes("property")) return "Properties";
  if (n.includes("document") || n.includes("summary")) return "Document Info";
  if (n.includes("content") || n.includes("central") || n.includes("3dcc")) return "3D ContentCentral";
  return "Other";
}

export function analyzeFile(buffer: ArrayBuffer, fileName: string): AnalysisResult {
  const fileSize = buffer.byteLength;
  const fileType = detectFileType(fileName);

  let cfbFile: CFB.CFB$Container;
  try {
    cfbFile = CFB.read(new Uint8Array(buffer), { type: "array" });
  } catch {
    return {
      fileName, fileSize, fileType, healthScore: 0,
      findings: [{
        id: "parse-error", severity: "error", title: "Failed to parse file",
        detail: "Could not parse as OLE2/CFB compound file. The file may be corrupted or not a valid SolidWorks file.",
        recommendation: "Verify the file opens correctly in SolidWorks.", impact: "Cannot analyze", points: 100,
      }],
      streams: [],
      stats: { totalStreams: 0, configCount: 0, oleObjectCount: 0, previewImageSize: 0, hasDesignTable: false, has3DCC: false, largestStream: { name: "", size: 0 }, streamCategories: {} },
    };
  }

  const entries = cfbFile.FileIndex.filter((e) => e.name && e.name !== "Root Entry" && e.type !== 1);
  const streams: StreamInfo[] = entries.map((e) => ({
    name: e.name,
    size: e.size,
    category: categorizeStream(e.name),
  }));

  // Gather stats
  let configCount = 0;
  let oleObjectCount = 0;
  let previewImageSize = 0;
  let hasDesignTable = false;
  let has3DCC = false;
  let largestStream = { name: "", size: 0 };
  const streamCategories: Record<string, number> = {};

  for (const s of streams) {
    streamCategories[s.category] = (streamCategories[s.category] || 0) + 1;
    if (s.size > largestStream.size) largestStream = { name: s.name, size: s.size };
  }

  // Detect configs from full entry paths
  const allNames = cfbFile.FileIndex.map((e) => e.name.toLowerCase());
  const fullPaths = cfbFile.FullPaths || [];

  for (const p of fullPaths) {
    const pl = p.toLowerCase();
    if (pl.includes("configuration") || pl.match(/config\d/) || pl.includes("cfg")) configCount++;
    if (pl.includes("ole") || pl.includes("object pool") || pl.includes("package")) oleObjectCount++;
    if (pl.includes("preview") || pl.includes("png preview") || pl.includes("bitmap")) {
      const entry = cfbFile.FileIndex[fullPaths.indexOf(p)];
      if (entry) previewImageSize += entry.size;
    }
    if (pl.includes("design table") || pl.includes("excel") || pl.includes("designtable")) hasDesignTable = true;
    if (pl.includes("3dcontentcentral") || pl.includes("3dcc") || pl.includes("contentcentral")) has3DCC = true;
  }

  // Also scan names directly
  for (const n of allNames) {
    if (n.includes("designtable") || n.includes("design table")) hasDesignTable = true;
    if (n.includes("3dcontentcentral") || n.includes("contentcentral")) has3DCC = true;
  }

  // If no configs detected from paths, estimate from entry patterns  
  if (configCount === 0) {
    // Count unique config-like entries
    const configEntries = new Set<string>();
    for (const p of fullPaths) {
      const match = p.match(/[Cc]onfiguration[s]?\/([^/]+)/);
      if (match) configEntries.add(match[1]);
    }
    configCount = Math.max(configEntries.size, 1); // At least 1 (default config)
  }

  const stats = { totalStreams: streams.length, configCount, oleObjectCount, previewImageSize, hasDesignTable, has3DCC, largestStream, streamCategories };

  // Run lint checks
  const findings: LintFinding[] = [];

  // File size checks
  const sizeMB = fileSize / (1024 * 1024);
  if (fileType === "part" && sizeMB > 50) {
    findings.push({
      id: "file-size-part", severity: "error", title: "Part file exceeds 50 MB",
      detail: `File is ${sizeMB.toFixed(1)} MB. Parts over 50 MB cause significant rebuild lag and slow assembly loading.`,
      recommendation: "Simplify geometry, remove unused features, or use Defeature to create simplified representations.",
      impact: "Rebuild times, assembly load times, file save times", points: 20,
    });
  } else if (fileType === "part" && sizeMB > 20) {
    findings.push({
      id: "file-size-part-warn", severity: "warning", title: "Part file is large (>20 MB)",
      detail: `File is ${sizeMB.toFixed(1)} MB. Consider reviewing for optimization opportunities.`,
      recommendation: "Check for imported geometry that could be simplified, or excessive feature history.",
      impact: "Rebuild and save performance", points: 10,
    });
  } else if (fileType === "assembly" && sizeMB > 200) {
    findings.push({
      id: "file-size-asm", severity: "error", title: "Assembly file exceeds 200 MB",
      detail: `File is ${sizeMB.toFixed(1)} MB. Large assemblies should use lightweight/display state strategies.`,
      recommendation: "Use SpeedPak, Lightweight mode, or break into sub-assemblies.",
      impact: "Open time, stability, collaboration difficulty", points: 20,
    });
  } else if (fileType === "assembly" && sizeMB > 80) {
    findings.push({
      id: "file-size-asm-warn", severity: "warning", title: "Assembly file is large (>80 MB)",
      detail: `File is ${sizeMB.toFixed(1)} MB.`,
      recommendation: "Consider sub-assembly structure or SpeedPak representations.",
      impact: "Load and rebuild performance", points: 10,
    });
  }

  if (sizeMB <= 20 && fileType === "part") {
    findings.push({ id: "file-size-ok", severity: "pass", title: "File size is healthy", detail: `${sizeMB.toFixed(1)} MB — within recommended limits.`, recommendation: "", impact: "", points: 0 });
  }

  // Configuration checks
  if (configCount > 20) {
    findings.push({
      id: "config-excessive", severity: "error", title: `Excessive configurations (${configCount})`,
      detail: "More than 20 configurations significantly increases file size and rebuild time.",
      recommendation: "Use Design Tables with Excel link, or split into a family of separate parts.",
      impact: "Every config stores geometry data, multiplying file size", points: 20,
    });
  } else if (configCount > 10) {
    findings.push({
      id: "config-high", severity: "warning", title: `High configuration count (${configCount})`,
      detail: "More than 10 configurations can impact performance.",
      recommendation: "Review if all configurations are actively used. Consider a Design Library approach.",
      impact: "File size and rebuild time scale with configurations", points: 10,
    });
  } else {
    findings.push({ id: "config-ok", severity: "pass", title: `Configuration count OK (${configCount})`, detail: "Within recommended limits.", recommendation: "", impact: "", points: 0 });
  }

  // Preview image
  if (previewImageSize > 1024 * 1024) {
    findings.push({
      id: "preview-large", severity: "warning", title: `Large preview image (${(previewImageSize / 1024).toFixed(0)} KB)`,
      detail: "Preview images over 1 MB add unnecessary bloat. SolidWorks can save high-res previews by default.",
      recommendation: "In SolidWorks: Tools → Options → System Options → General → uncheck 'Store high quality image data'.",
      impact: "Adds to every file save and network transfer", points: 8,
    });
  } else if (previewImageSize > 0) {
    findings.push({ id: "preview-ok", severity: "pass", title: "Preview image size OK", detail: `${(previewImageSize / 1024).toFixed(0)} KB`, recommendation: "", impact: "", points: 0 });
  }

  // Design table
  if (hasDesignTable) {
    findings.push({
      id: "design-table", severity: "info", title: "Design Table detected",
      detail: "Design tables embed Excel data which increases file size and can cause rebuild delays.",
      recommendation: "Ensure the design table is necessary. Consider linking to an external Excel file instead of embedding.",
      impact: "Embedded Excel objects add OLE overhead", points: 5,
    });
  }

  // OLE objects
  if (oleObjectCount > 3) {
    findings.push({
      id: "ole-bloat", severity: "warning", title: `Multiple OLE objects detected (${oleObjectCount})`,
      detail: "Embedded OLE objects (Excel, Word, etc.) significantly increase file size.",
      recommendation: "Remove unnecessary embedded objects. Link externally where possible.",
      impact: "Each OLE object adds significant overhead", points: 12,
    });
  } else if (oleObjectCount > 0) {
    findings.push({
      id: "ole-present", severity: "info", title: `OLE objects present (${oleObjectCount})`,
      detail: "Some embedded objects detected.", recommendation: "Review if all embedded objects are necessary.",
      impact: "Minor size overhead", points: 3,
    });
  }

  // 3D ContentCentral
  if (has3DCC) {
    findings.push({
      id: "3dcc-bloat", severity: "warning", title: "3D ContentCentral metadata detected",
      detail: "Parts downloaded from 3D ContentCentral often contain excessive metadata and bloated geometry.",
      recommendation: "Save as a new part and rebuild with minimal features, or use Toolbox equivalents.",
      impact: "Bloated files, unnecessary metadata, poor feature trees", points: 10,
    });
  }

  // Stream count check
  if (streams.length > 100) {
    findings.push({
      id: "stream-count", severity: "warning", title: `High stream count (${streams.length})`,
      detail: "An unusually high number of internal streams may indicate file bloat or corruption.",
      recommendation: "Try File → Save As to a new file to compact the internal structure.",
      impact: "File I/O performance", points: 8,
    });
  }

  // Calculate score
  const totalDeductions = findings.reduce((sum, f) => sum + f.points, 0);
  const healthScore = Math.max(0, Math.min(100, 100 - totalDeductions));

  return { fileName, fileSize, fileType, healthScore, findings, streams, stats };
}

export function resultsToCSV(results: AnalysisResult[]): string {
  const headers = ["File Name", "File Type", "Size (MB)", "Health Score", "Configs", "OLE Objects", "Preview Size (KB)", "Design Table", "3DCC", "Streams", "Issues", "Top Issue"];
  const rows = results.map((r) => [
    r.fileName,
    r.fileType,
    (r.fileSize / 1024 / 1024).toFixed(1),
    r.healthScore.toString(),
    r.stats.configCount.toString(),
    r.stats.oleObjectCount.toString(),
    (r.stats.previewImageSize / 1024).toFixed(0),
    r.stats.hasDesignTable ? "Yes" : "No",
    r.stats.has3DCC ? "Yes" : "No",
    r.stats.totalStreams.toString(),
    r.findings.filter((f) => f.severity !== "pass").length.toString(),
    r.findings.filter((f) => f.severity !== "pass")[0]?.title || "None",
  ]);
  return [headers, ...rows].map((r) => r.map((c) => `"${c}"`).join(",")).join("\n");
}
