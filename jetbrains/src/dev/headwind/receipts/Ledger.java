package dev.headwind.receipts;

import com.intellij.openapi.util.Key;
import com.intellij.openapi.util.io.FileUtilRt;
import com.intellij.openapi.vfs.VfsUtilCore;
import com.intellij.openapi.vfs.VirtualFile;
import com.intellij.psi.PsiFile;
import java.io.IOException;
import java.io.StringReader;
import java.util.List;
import java.util.Properties;

/**
 * The file with all results that belongs to a document. A small file called {@code .receipts} in a folder above the document
 * names it:
 *
 * <pre>
 * record = web/public/record.json
 * default = .0%
 * files = README.md, METHOD.md
 * </pre>
 *
 * Documents without such a file above them are left alone.
 */
record Ledger(VirtualFile file, Json.Value record, String byDefault, String broken) {
    private static final String SETTINGS = ".receipts";
    private static final Key<Cached> CACHE = Key.create("dev.headwind.receipts.record");

    private record Cached(long stamp, Json.Value record, String broken) {}

    /** The record for a document, or null if the document takes no part in this. */
    static Ledger of(PsiFile document) {
        VirtualFile here = document.getOriginalFile().getVirtualFile();
        if (here == null || !"md".equalsIgnoreCase(here.getExtension())) return null;
        for (VirtualFile folder = here.getParent(); folder != null; folder = folder.getParent()) {
            VirtualFile settings = folder.findChild(SETTINGS);
            if (settings != null && !settings.isDirectory()) return read(folder, settings, here);
        }
        return null;
    }

    private static Ledger read(VirtualFile folder, VirtualFile settings, VirtualFile document) {
        Properties found = new Properties();
        try {
            found.load(new StringReader(VfsUtilCore.loadText(settings)));
        } catch (IOException | IllegalArgumentException e) {
            return null;
        }
        String files = found.getProperty("files", "").trim();
        String name = VfsUtilCore.getRelativePath(document, folder);
        if (!files.isEmpty() && !List.of(files.split("\\s*,\\s*")).contains(name)) return null;
        String path = found.getProperty("record", "record.json").trim();
        String format = found.getProperty("default", "").trim();
        VirtualFile file = folder.findFileByRelativePath(path);
        if (file == null || file.isDirectory()) return new Ledger(null, null, null, "There is no " + path);
        Cached cached = file.getUserData(CACHE);
        if (cached == null || cached.stamp() != file.getModificationStamp()) {
            cached = parse(file, path);
            file.putUserData(CACHE, cached);
        }
        return new Ledger(file, cached.record(), format.isEmpty() ? null : format, cached.broken());
    }

    private static Cached parse(VirtualFile file, String path) {
        long stamp = file.getModificationStamp();
        if (file.getLength() > FileUtilRt.MEGABYTE * 20L) return new Cached(stamp, null, path + " is too large");
        try {
            return new Cached(stamp, Json.read(VfsUtilCore.loadText(file)), null);
        } catch (IOException | RuntimeException e) {
            return new Cached(stamp, null, path + " cannot be read: " + e.getMessage());
        }
    }

    /** What the document has to say, or null if the record has no such value. */
    String expected(Receipts.Receipt receipt) {
        Json.Value value = Receipts.lookUp(record, receipt.path());
        return value == null ? null : Receipts.write(value.content(), receipt.format() == null ? byDefault : receipt.format());
    }
}
