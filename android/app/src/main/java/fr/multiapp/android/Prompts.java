package fr.multiapp.android;

import android.app.Activity;
import android.app.AlertDialog;
import android.widget.EditText;

import org.mozilla.geckoview.AllowOrDeny;
import org.mozilla.geckoview.GeckoResult;
import org.mozilla.geckoview.GeckoSession;
import org.mozilla.geckoview.GeckoSession.PromptDelegate;

import java.util.ArrayList;
import java.util.List;

/** Fenêtres demandées par les pages : listes de choix, messages et questions. */
final class Prompts implements PromptDelegate {
    private final Activity activity;

    Prompts(Activity activity) {
        this.activity = activity;
    }

    private GeckoResult<PromptResponse> show(AlertDialog.Builder builder, BasePrompt prompt, GeckoResult<PromptResponse> result) {
        builder.setTitle(prompt.title);
        builder.setOnDismissListener(d -> { if (!prompt.isComplete()) result.complete(prompt.dismiss()); });
        builder.show();
        return result;
    }

    @Override
    public GeckoResult<PromptResponse> onAlertPrompt(GeckoSession session, AlertPrompt prompt) {
        return show(new AlertDialog.Builder(activity).setMessage(prompt.message).setPositiveButton("OK", null), prompt, new GeckoResult<>());
    }

    @Override
    public GeckoResult<PromptResponse> onButtonPrompt(GeckoSession session, ButtonPrompt prompt) {
        GeckoResult<PromptResponse> result = new GeckoResult<>();
        return show(new AlertDialog.Builder(activity).setMessage(prompt.message)
            .setPositiveButton("OK", (d, w) -> result.complete(prompt.confirm(ButtonPrompt.Type.POSITIVE)))
            .setNegativeButton("Annuler", (d, w) -> result.complete(prompt.confirm(ButtonPrompt.Type.NEGATIVE))), prompt, result);
    }

    @Override
    public GeckoResult<PromptResponse> onTextPrompt(GeckoSession session, TextPrompt prompt) {
        GeckoResult<PromptResponse> result = new GeckoResult<>();
        EditText field = new EditText(activity);
        field.setText(prompt.defaultValue);
        return show(new AlertDialog.Builder(activity).setMessage(prompt.message).setView(field)
            .setPositiveButton("OK", (d, w) -> result.complete(prompt.confirm(field.getText().toString())))
            .setNegativeButton("Annuler", null), prompt, result);
    }

    @Override
    public GeckoResult<PromptResponse> onBeforeUnloadPrompt(GeckoSession session, BeforeUnloadPrompt prompt) {
        return GeckoResult.fromValue(prompt.confirm(AllowOrDeny.ALLOW));
    }

    @Override
    public GeckoResult<PromptResponse> onChoicePrompt(GeckoSession session, ChoicePrompt prompt) {
        GeckoResult<PromptResponse> result = new GeckoResult<>();
        List<ChoicePrompt.Choice> choices = new ArrayList<>();
        flatten(prompt.choices, choices);
        String[] labels = new String[choices.size()];
        boolean[] checked = new boolean[choices.size()];
        int selected = -1;
        for (int i = 0; i < labels.length; i++) {
            labels[i] = choices.get(i).label;
            checked[i] = choices.get(i).selected;
            if (checked[i]) selected = i;
        }
        AlertDialog.Builder builder = new AlertDialog.Builder(activity);
        if (prompt.type == ChoicePrompt.Type.MULTIPLE) {
            builder.setMultiChoiceItems(labels, checked, (d, i, on) -> checked[i] = on).setPositiveButton("OK", (d, w) -> {
                List<String> ids = new ArrayList<>();
                for (int i = 0; i < checked.length; i++) if (checked[i]) ids.add(choices.get(i).id);
                result.complete(prompt.confirm(ids.toArray(new String[0])));
            });
        } else {
            builder.setSingleChoiceItems(labels, selected, (d, i) -> {
                if (choices.get(i).disabled) return;
                result.complete(prompt.confirm(choices.get(i).id));
                d.dismiss();
            });
        }
        return show(builder, prompt, result);
    }

    private static void flatten(ChoicePrompt.Choice[] from, List<ChoicePrompt.Choice> to) {
        for (ChoicePrompt.Choice choice : from) {
            if (choice.items != null) flatten(choice.items, to);
            else if (!choice.separator) to.add(choice);
        }
    }
}
