using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text;
using ACadSharp;
using ACadSharp.IO;

internal static class Program
{
    private static readonly List<string> Notes = new List<string>();

    private static void Note(object sender, NotificationEventArgs e)
    {
        if (Notes.Count < 30)
        {
            Notes.Add(e.NotificationType + ": " + e.Message);
        }
    }

    private static string Esc(string s)
    {
        if (s == null) return "";
        StringBuilder b = new StringBuilder();
        foreach (char c in s)
        {
            if (c == '"' || c == '\\') b.Append('\\').Append(c);
            else if (c == '\n') b.Append("\\n");
            else if (c == '\r') b.Append("\\r");
            else if (c == '\t') b.Append("\\t");
            else if (c < 32) b.Append(' ');
            else b.Append(c);
        }
        return b.ToString();
    }

    private static string Json(string input, string output, bool ok, string error,
        long readMs, long writeMs, long totalMs, long dxfBytes,
        int entities, int layers, int layouts, int normalizedLayers, int normalizedEntities)
    {
        StringBuilder b = new StringBuilder();
        b.Append('{');
        b.Append("\"input\":\"").Append(Esc(input)).Append("\",");
        b.Append("\"output\":\"").Append(Esc(output)).Append("\",");
        b.Append("\"ok\":").Append(ok ? "true" : "false").Append(',');
        if (error != null) b.Append("\"error\":\"").Append(Esc(error)).Append("\",");
        b.Append("\"readMs\":").Append(readMs).Append(',');
        b.Append("\"writeMs\":").Append(writeMs).Append(',');
        b.Append("\"totalMs\":").Append(totalMs).Append(',');
        b.Append("\"dxfBytes\":").Append(dxfBytes).Append(',');
        b.Append("\"entities\":").Append(entities).Append(',');
        b.Append("\"layers\":").Append(layers).Append(',');
        b.Append("\"layouts\":").Append(layouts).Append(',');
        b.Append("\"normalizedLayers\":").Append(normalizedLayers).Append(',');
        b.Append("\"normalizedEntities\":").Append(normalizedEntities).Append(',');
        b.Append("\"notifications\":[");
        for (int i = 0; i < Notes.Count; i++)
        {
            if (i > 0) b.Append(',');
            b.Append('"').Append(Esc(Notes[i])).Append('"');
        }
        b.Append("]}");
        return b.ToString();
    }

    // MLightCAD 会跳过带 xref 标志的图层，并拒绝没有图层名的实体。
    // ACadSharp 会把 DWG 里的 xref 标志原样写入 DXF，所以写出后统一修正。
    private static void NormalizeDxf(string path, Encoding encoding, out int normalizedLayers, out int normalizedEntities)
    {
        normalizedLayers = 0;
        normalizedEntities = 0;
        string[] lines = File.ReadAllLines(path, encoding);
        List<string> output = new List<string>(lines.Length + 128);

        int i = 0;
        while (i + 1 < lines.Length)
        {
            string code = lines[i].Trim();
            if (code != "0")
            {
                output.Add(lines[i]);
                output.Add(lines[i + 1]);
                i += 2;
                continue;
            }

            int end = i + 2;
            while (end + 1 < lines.Length && lines[end].Trim() != "0") end += 2;

            List<string> record = new List<string>(end - i);
            for (int j = i; j < end; j++) record.Add(lines[j]);

            bool layer = lines[i + 1] == "LAYER";
            bool entity = false;
            int acDbIndex = -1;
            int layerIndex = -1;
            for (int j = 0; j + 1 < record.Count; j += 2)
            {
                string c = record[j].Trim();
                if (c == "100" && record[j + 1] == "AcDbEntity") acDbIndex = j;
                else if (c == "8") layerIndex = j;
            }
            entity = acDbIndex >= 0 && !layer;

            if (layer)
            {
                for (int j = 0; j + 1 < record.Count; j += 2)
                {
                    if (record[j].Trim() != "70") continue;
                    int flags;
                    if (int.TryParse(record[j + 1], out flags))
                    {
                        int cleared = flags & ~(16 | 32 | 64);
                        if (cleared != flags)
                        {
                            record[j + 1] = cleared.ToString();
                            normalizedLayers++;
                        }
                    }
                }
            }
            else if (entity)
            {
                if (layerIndex >= 0 && record[layerIndex + 1].Trim().Length == 0)
                {
                    record[layerIndex + 1] = "0";
                    normalizedEntities++;
                }
                else if (layerIndex < 0 && acDbIndex >= 0)
                {
                    record.Insert(acDbIndex + 2, "0");
                    record.Insert(acDbIndex + 2, "8");
                    normalizedEntities++;
                }
            }

            output.AddRange(record);
            i = end;
        }
        for (; i < lines.Length; i++) output.Add(lines[i]);

        File.WriteAllText(path, string.Join("\r\n", output), new UTF8Encoding(false));
    }

    // ACadSharp 对 AC1018 不设置文件头里的代码页，字符串会按默认编码解码。
    // 先读头拿到 gb2312，再把 reader 的 _encoding 换成正确代码页后重新读取。
    private static void ApplyCodePage(DwgReader reader)
    {
        string page = null;
        try
        {
            var header = reader.ReadHeader();
            page = header == null ? null : header.CodePage;
        }
        catch
        {
        }

        Encoding encoding;
        try
        {
            encoding = String.IsNullOrEmpty(page)
                ? Encoding.GetEncoding(936)
                : Encoding.GetEncoding(page);
        }
        catch
        {
            encoding = Encoding.GetEncoding(936);
        }

        FieldInfo field = typeof(DwgReader).BaseType.GetField("_encoding", BindingFlags.Instance | BindingFlags.NonPublic);
        if (field != null) field.SetValue(reader, encoding);
    }

    private static int Main(string[] args)
    {
        string input = null;
        string output = null;
        string report = null;
        for (int i = 0; i < args.Length; i++)
        {
            if (args[i] == "--input" && i + 1 < args.Length) input = args[++i];
            else if (args[i] == "--output" && i + 1 < args.Length) output = args[++i];
            else if (args[i] == "--report" && i + 1 < args.Length) report = args[++i];
        }
        if (input == null || output == null)
        {
            Console.Error.WriteLine("usage: cad-convert --input <dwg> --output <dxf> [--report <json>]");
            return 2;
        }

        string result;
        Stopwatch sw = Stopwatch.StartNew();
        long readMs = 0;
        long writeMs = 0;
        long dxfBytes = 0;
        int entities = 0;
        int layers = 0;
        int layouts = 0;
        int normalizedLayers = 0;
        int normalizedEntities = 0;
        bool ok = false;
        string error = null;

        try
        {
            CadDocument doc;
            Stopwatch rw = Stopwatch.StartNew();
            if (String.Equals(Path.GetExtension(input), ".dxf", StringComparison.OrdinalIgnoreCase))
            {
                using (DxfReader reader = new DxfReader(input))
                {
                    reader.OnNotification += Note;
                    doc = reader.Read();
                }
            }
            else
            {
                using (DwgReader reader = new DwgReader(input))
                {
                    reader.OnNotification += Note;
                    ApplyCodePage(reader);
                    doc = reader.Read();
                }
            }
            readMs = rw.ElapsedMilliseconds;

            foreach (var e in doc.Entities) { entities++; }
            foreach (var l in doc.Layers) { layers++; }
            foreach (var l in doc.Layouts) { layouts++; }

            string full = Path.GetFullPath(output);
            string dir = Path.GetDirectoryName(full);
            if (!String.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            string tmp = full + ".tmp";

            Stopwatch ww = Stopwatch.StartNew();
            using (DxfWriter writer = new DxfWriter(tmp, doc, false))
            {
                writer.OnNotification += Note;
                writer.Write();
            }
            writeMs = ww.ElapsedMilliseconds;

            Encoding dxfEncoding;
            if (doc.Header.Version < ACadVersion.AC1021)
            {
                try { dxfEncoding = Encoding.GetEncoding(doc.Header.CodePage); }
                catch { dxfEncoding = Encoding.GetEncoding(936); }
            }
            else
            {
                dxfEncoding = new UTF8Encoding(false);
            }
            NormalizeDxf(tmp, dxfEncoding, out normalizedLayers, out normalizedEntities);

            if (File.Exists(full)) File.Delete(full);
            File.Move(tmp, full);
            dxfBytes = new FileInfo(full).Length;
            ok = dxfBytes > 0;
            if (!ok) error = "DXF is empty";
        }
        catch (Exception ex)
        {
            error = ex.GetType().Name + ": " + ex.Message;
        }

        result = Json(input, output, ok, error, readMs, writeMs, sw.ElapsedMilliseconds,
            dxfBytes, entities, layers, layouts, normalizedLayers, normalizedEntities);
        if (report != null)
        {
            try
            {
                string rdir = Path.GetDirectoryName(Path.GetFullPath(report));
                if (!String.IsNullOrEmpty(rdir)) Directory.CreateDirectory(rdir);
                File.WriteAllText(report, result, new UTF8Encoding(false));
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine("report write failed: " + ex.Message);
            }
        }
        Console.WriteLine(result);
        return ok ? 0 : 1;
    }
}
