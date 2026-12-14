package dev.rovide.mobile;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.os.IBinder;

/** Keep the process eligible for network access while the user switches apps or picks a file. */
public final class SessionService extends Service {
    private static final String CHANNEL = "interactive-ssh";
    @Override public void onCreate() {
        super.onCreate();
        NotificationManager manager = getSystemService(NotificationManager.class);
        NotificationChannel channel = new NotificationChannel(CHANNEL, "SSH 会话",
                NotificationManager.IMPORTANCE_LOW);
        channel.setShowBadge(false);
        manager.createNotificationChannel(channel);
        Intent reopen = new Intent(this,MainActivity.class)
                .setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pending = PendingIntent.getActivity(this,0,reopen,PendingIntent.FLAG_IMMUTABLE);
        Notification notification = new Notification.Builder(this,CHANNEL)
                .setSmallIcon(R.drawable.ic_session)
                .setContentTitle("Rovide · SSH 会话运行中")
                .setContentText("点按返回终端，断开全部连接后停止后台运行。")
                .setContentIntent(pending).setCategory(Notification.CATEGORY_SERVICE)
                .setOngoing(true).setShowWhen(false).build();
        startForeground(7,notification);
    }

    @Override public int onStartCommand(Intent intent,int flags,int startId) {
        return START_NOT_STICKY;
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
