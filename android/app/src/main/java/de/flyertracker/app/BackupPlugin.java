package de.flyertracker.app;

import android.content.Intent;
import android.net.Uri;
import androidx.core.content.FileProvider;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;

/** Schreibt die Sicherung in eine Datei und öffnet das Teilen-Menü. */
@CapacitorPlugin(name = "Backup")
public class BackupPlugin extends Plugin {
    @PluginMethod
    public void share(PluginCall call) {
        String name = call.getString("name"), data = call.getString("data");
        if (name == null || data == null || name.contains("/")) { call.reject("Ungültige Sicherung"); return; }
        try {
            File file = new File(getContext().getCacheDir(), name);
            try (FileOutputStream out = new FileOutputStream(file)) { out.write(data.getBytes(StandardCharsets.UTF_8)); }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            Intent send = new Intent(Intent.ACTION_SEND).setType(name.endsWith(".csv") ? "text/csv" : name.endsWith(".gpx") ? "application/gpx+xml" : "application/json").putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            send.setClipData(android.content.ClipData.newRawUri(name, uri));
            getActivity().startActivity(Intent.createChooser(send, "Sicherung speichern"));
            call.resolve();
        } catch (Exception e) { call.reject("Datei konnte nicht geschrieben werden", e); }
    }
}
