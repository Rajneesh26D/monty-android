package com.monty.study;

import android.content.*;
import android.content.pm.PackageInstaller;
import android.os.Build;

/**
 * Receives the result of a PackageInstaller session. Android delivers the user-action
 * intent here for streaming installs, which is far more reliable than the legacy
 * ACTION_INSTALL_PACKAGE activity on newer OEM builds.
 */
public class UpdateInstallReceiver extends BroadcastReceiver {
    public static final String ACTION_INSTALL_STATUS = "com.monty.study.UPDATE_INSTALL_STATUS";

    @SuppressWarnings("deprecation")
    private static Intent userAction(Intent intent) {
        if (Build.VERSION.SDK_INT >= 33)
            return intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class);
        return intent.getParcelableExtra(Intent.EXTRA_INTENT);
    }

    @Override public void onReceive(Context context, Intent intent) {
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirmation = userAction(intent);
            UpdateService.prefs(context).edit()
                .putString("updateStage", "confirmation")
                .putString("installMessage", "Tap Install/Update in Android's installer to finish. Your study data is kept.")
                .apply();
            if (confirmation != null) {
                confirmation.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                try {
                    context.startActivity(confirmation);
                    return;
                } catch (Exception ignored) { /* Report the actionable fallback below. */ }
            }
            UpdateService.prefs(context).edit()
                .putString("installMessage", "Android needs confirmation. Open Monty and tap Open installer again.")
                .apply();
        } else if (status == PackageInstaller.STATUS_SUCCESS) {
            UpdateService.prefs(context).edit()
                .putInt("installStatus", status)
                .putString("updateStage", "installed")
                .putString("installMessage", "Update installed successfully. Your study data is kept.")
                .apply();
        } else {
            int reason = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            String detail = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
            UpdateService.prefs(context).edit()
                .putInt("installStatus", status)
                .putString("updateStage", "error")
                .putString("installMessage", "Android could not install the update (" + status
                    + (reason != status ? "/" + reason : "") + ")"
                    + (detail == null ? "." : ": " + detail)
                    + " Your app and study data are kept; retry or install the downloaded APK.")
                .apply();
        }
    }
}
