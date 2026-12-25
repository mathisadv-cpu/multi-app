package fr.multiapp.android;

import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Canvas;
import android.graphics.ColorFilter;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.RadialGradient;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.view.Gravity;
import android.view.View;
import android.widget.ImageView;
import android.widget.TextView;

import androidx.core.graphics.PathParser;

/** Couleurs et petits composants. Les teintes suivent ui/style.css : tout découle de h (teinte) et c (intensité). */
final class Ui {
    static final String[][] COLORS = {
        {"violet", "Violet", "305"}, {"ocean", "Océan", "252"}, {"lagon", "Lagon", "205"}, {"emeraude", "Émeraude", "160"},
        {"soleil", "Soleil", "85"}, {"braise", "Braise", "42"}, {"rose", "Rose", "358"}, {"minuit", "Minuit", "305"}};

    final Context context;
    final boolean dark;
    final int bg, raised, solid, line, text, muted, tint, tintInk;
    private final double h, c;
    private final float density;

    Ui(Context context, String color, boolean dark) {
        this.context = context;
        this.dark = dark;
        density = context.getResources().getDisplayMetrics().density;
        h = hue(color);
        boolean gray = color.equals("minuit");
        c = gray ? 0 : 1;
        text = dark ? oklch(.965, .012, 1) : oklch(.21, .04, 1);
        bg = dark ? (gray ? 0xff000000 : oklch(.185, .024, 1)) : oklch(.955, .014, 1);
        raised = dark ? oklch(.27, .036, .72) : 0xb8ffffff;
        solid = dark ? oklch(.24, .032, 1) : 0xffffffff;
        line = oklch(.6, .06, .25);
        muted = dark ? oklch(.76, .035, 1) : oklch(.45, .045, 1);
        tint = gray ? text : dark ? oklch(.525, .2, 1) : oklch(.51, .19, 1);
        tintInk = gray ? bg : 0xffffffff;
    }

    static double hue(String color) {
        for (String[] item : COLORS) if (item[0].equals(color)) return Double.parseDouble(item[2]);
        return 305;
    }

    static int swatch(String color) {
        return oklch(.6, color.equals("minuit") ? 0 : .19, hue(color), 1);
    }

    private int oklch(double l, double chroma, double alpha) {
        return oklch(l, chroma * c, h, alpha);
    }

    /** oklch (CSS) vers ARGB. */
    static int oklch(double l, double chroma, double hue, double alpha) {
        double a = chroma * Math.cos(Math.toRadians(hue)), b = chroma * Math.sin(Math.toRadians(hue));
        double x = Math.pow(l + .3963377774 * a + .2158037573 * b, 3);
        double y = Math.pow(l - .1055613458 * a - .0638541728 * b, 3);
        double z = Math.pow(l - .0894841775 * a - 1.2914855480 * b, 3);
        return (int) Math.round(alpha * 255) << 24
            | channel(4.0767416621 * x - 3.3077115913 * y + .2309699292 * z) << 16
            | channel(-1.2684380046 * x + 2.6097574011 * y - .3413193965 * z) << 8
            | channel(-.0041960863 * x - .7034186147 * y + 1.7076147010 * z);
    }

    private static int channel(double v) {
        v = v <= .0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - .055;
        return (int) Math.round(Math.max(0, Math.min(1, v)) * 255);
    }

    int dp(double value) {
        return (int) Math.round(value * density);
    }

    GradientDrawable shape(int color, double radius) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(color);
        d.setCornerRadius(dp(radius));
        return d;
    }

    /** Fond qui réagit au toucher. */
    Drawable press(int color, double radius) {
        return new RippleDrawable(ColorStateList.valueOf(line | 0x40000000), shape(color, radius), shape(0xffffffff, radius));
    }

    TextView label(String value, float size, int color, boolean bold) {
        TextView view = new TextView(context);
        view.setText(value);
        view.setTextSize(size);
        view.setTextColor(color);
        view.setTypeface(Typeface.create(bold ? "sans-serif-medium" : "sans-serif", bold ? Typeface.BOLD : Typeface.NORMAL));
        return view;
    }

    TextView button(String value, boolean main, Runnable action) {
        TextView view = label(value, 15, main ? tintInk : text, true);
        view.setGravity(Gravity.CENTER);
        view.setPadding(dp(18), dp(12), dp(18), dp(12));
        view.setBackground(press(main ? tint : raised, 14));
        view.setOnClickListener(v -> action.run());
        return view;
    }

    ImageView icon(String name, int color, String description, Runnable action) {
        ImageView view = new ImageView(context);
        view.setImageDrawable(new Art("i-" + name, color));
        view.setScaleType(ImageView.ScaleType.FIT_CENTER);
        view.setPadding(dp(13), dp(13), dp(13), dp(13));
        view.setBackground(press(0, 24));
        view.setContentDescription(description);
        view.setOnClickListener(v -> action.run());
        return view;
    }

    ImageView logo(Service service, int color) {
        ImageView view = new ImageView(context);
        view.setScaleType(ImageView.ScaleType.FIT_CENTER);
        view.setImageDrawable(logoArt(service, color));
        return view;
    }

    static Drawable logoArt(Service service, int color) {
        return service.text() == null ? new Art("logo-" + service.id(), color) : new Word(service.text(), color);
    }

    /** Dessin vectoriel de Paths, ajusté à la place disponible. */
    static class Art extends Drawable {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path[] paths;
        private final float[] strokes;
        boolean filled;

        Art(String name, int color) {
            String[][] parts = Paths.ALL.get(name);
            paths = new Path[parts.length];
            strokes = new float[parts.length];
            for (int i = 0; i < parts.length; i++) {
                strokes[i] = Float.parseFloat(parts[i][0]);
                paths[i] = PathParser.createPathFromPathData(parts[i][1]);
            }
            paint.setColor(color);
            paint.setStrokeCap(Paint.Cap.ROUND);
            paint.setStrokeJoin(Paint.Join.ROUND);
        }

        @Override public void draw(Canvas canvas) {
            float scale = Math.min(getBounds().width(), getBounds().height()) / 24f;
            canvas.save();
            canvas.translate(getBounds().exactCenterX() - 12 * scale, getBounds().exactCenterY() - 12 * scale);
            canvas.scale(scale, scale);
            for (int i = 0; i < paths.length; i++) {
                paint.setStrokeWidth(strokes[i]);
                paint.setStyle(strokes[i] == 0 ? Paint.Style.FILL : filled ? Paint.Style.FILL_AND_STROKE : Paint.Style.STROKE);
                canvas.drawPath(paths[i], paint);
            }
            canvas.restore();
        }

        @Override public int getIntrinsicWidth() { return 240; }
        @Override public int getIntrinsicHeight() { return 240; }
        @Override public void setAlpha(int alpha) { }
        @Override public void setColorFilter(ColorFilter filter) { }
        @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
    }

    /** Logo écrit, pour les services sans dessin. */
    static class Word extends Drawable {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final String word;

        Word(String word, int color) {
            this.word = word;
            paint.setColor(color);
            paint.setTypeface(Typeface.create("sans-serif-black", Typeface.NORMAL));
            paint.setTextAlign(Paint.Align.CENTER);
        }

        @Override public void draw(Canvas canvas) {
            paint.setTextSize(getBounds().height() * (word.length() < 3 ? .66f : .5f));
            canvas.drawText(word, getBounds().exactCenterX(), getBounds().exactCenterY() - (paint.ascent() + paint.descent()) / 2, paint);
        }

        @Override public int getIntrinsicWidth() { return 240; }
        @Override public int getIntrinsicHeight() { return 240; }
        @Override public void setAlpha(int alpha) { }
        @Override public void setColorFilter(ColorFilter filter) { }
        @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
    }

    /** Aurore de l'accueil : trois lueurs peintes une fois, puis seulement déplacées. */
    static class Aurora extends View {
        private final Paint[] paints = new Paint[3];
        private final int bg;
        private final float reach;

        Aurora(Ui ui) {
            super(ui.context);
            bg = ui.bg;
            reach = ui.dp(330);
            double[] shift = {0, 45, -35};
            for (int i = 0; i < 3; i++) {
                int color = ui.dark ? oklch(.5 - i * .03, .16 * ui.c, ui.h + shift[i], .62) : oklch(.82, .1 * ui.c, ui.h + shift[i], .75);
                paints[i] = new Paint(Paint.DITHER_FLAG);
                paints[i].setShader(new RadialGradient(0, 0, reach, color, color & 0xffffff, Shader.TileMode.CLAMP));
            }
        }

        @Override protected void onDraw(Canvas canvas) {
            canvas.drawColor(bg);
            double t = android.os.SystemClock.uptimeMillis() / 9000.0;
            glow(canvas, 0, .1 + .12 * Math.sin(t), .06 + .06 * Math.cos(t * .8));
            glow(canvas, 1, .98 + .1 * Math.cos(t * .7), .34 + .1 * Math.sin(t * .9));
            glow(canvas, 2, .35 + .2 * Math.sin(t * .6), .96 + .05 * Math.cos(t));
            // Rien n'est redessiné quand l'accueil est masqué ou que les animations sont coupées.
            if (isShown() && android.animation.ValueAnimator.areAnimatorsEnabled()) postInvalidateDelayed(40); // assez pour un mouvement lent, et la batterie dure
        }

        private void glow(Canvas canvas, int i, double x, double y) {
            canvas.save();
            canvas.translate((float) (x * getWidth()), (float) (y * getHeight()));
            canvas.drawCircle(0, 0, reach, paints[i]);
            canvas.restore();
        }
    }
}
