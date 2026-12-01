# Cinder auf Railway starten

Du brauchst keinen Mac. Dein iPhone oder iPad öffnet später die Website; OpenCode und die Projektdateien laufen auf dem Server.

**Nicht unlimited:** Kostenlose OpenCode-Modelle können begrenzt oder zeitweise nicht verfügbar sein. Railway-Rechenleistung und Speicher kosten separat. Unser Aufbau nutzt zwei Dienste mit getrennten persistenten Volumes. Prüfe deinen Railway-Tarif, bevor du kostenpflichtige Ressourcen aktivierst. Der Free-Tarif kann für diesen Aufbau nicht ausreichen.

## 1. Das richtige GitHub-Projekt auswählen

Öffne [Railway → New Project](https://railway.com/new), melde dich an und wähle **Deploy from GitHub repo** → **particle-rose**.

Wichtig: Stelle in **Settings → Source → Branch** den Branch **`cinder-code`** ein. `main` enthält das frühere Projekt. Der Quellcode für Cinder liegt direkt im Stammverzeichnis des neuen Branches.

## 2. Zwei Dienste anlegen

| Dienstname | GitHub-Branch | Config File Path       | Volume-Mount |
| ---------- | ------------- | ---------------------- | ------------ |
| `web`      | `cinder-code` | `/railway.json`        | `/data`      |
| `agent`    | `cinder-code` | `/worker/railway.json` | `/data`      |

Beide Dienste verwenden dasselbe Repository und jeweils das Stammverzeichnis `/`. Die Volumes müssen **getrennt** sein. Das Agent-Volume enthält Projekt und OpenCode-Zustand; das Web-Volume enthält die private App-Datenbank.

## 3. Geheimnisse festlegen

Erzeuge zwei **verschiedene zufällige Zeichenfolgen mit mindestens 32 Zeichen** und ein starkes Login-Passwort mit mindestens 12 Zeichen. Trage sie ausschließlich unter Railway → Variables ein. Teile sie nicht im Chat oder in GitHub-Dateien.

Beim Dienst **agent**:

```text
CINDER_WORKER_TOKEN=<erstes zufälliges Geheimnis>
PORT=4097
WORKSPACE_ROOT=/data/project
AGENT_STATE_ROOT=/data/agent-state
PROJECT_MAX_MB=1024
```

Die Projektgröße muss unter deinem tatsächlichen Volume-Limit liegen. Lege auch CPU/RAM- und Kostenlimits in Railway fest.

Beim Dienst **web**:

```text
APP_AUTH_SECRET=<zweites zufälliges Geheimnis>
APP_LOGIN_PASSWORD=<dein Login-Passwort>
APP_DATA_DIR=/data
OPENCODE_SERVER_URL=http://agent.railway.internal:4097
OPENCODE_CONNECTION_KIND=gateway
OPENCODE_SERVER_USERNAME=opencode
OPENCODE_SERVER_PASSWORD=<dasselbe Geheimnis wie CINDER_WORKER_TOKEN>
OPENCODE_PROJECT_DIRECTORY=/data/project
OPENCODE_FREE_TERMS_VERIFIED=false
PROJECT_NAME=Mein Projekt
```

Falls Railway für `agent` einen anderen privaten DNS-Namen zeigt, verwende diesen Namen in `OPENCODE_SERVER_URL`.

## 4. Nur die Website öffentlich machen

Bei **web → Settings → Networking → Generate Domain** eine Domain erzeugen. Danach bei `web` ergänzen:

```text
APP_ORIGIN=https://DEINE-DOMAIN.up.railway.app
```

Setze die echte Adresse ein, ohne `/` am Ende, und deploye erneut. Für **agent keine öffentliche Domain und keinen öffentlichen TCP-Port** anlegen.

## 5. Kostenlose Modelle prüfen und aktivieren

OpenCode schreibt, dass Gratis-Chatmodelle OpenCode voraussetzen. Cinder verwendet deshalb den echten, unveränderten OpenCode-Agenten und dessen Server-API. Es greift nicht direkt mit einem nachgeahmten Client auf die Gratis-Inferenz zu.

Die [aktuellen OpenCode-Nutzungsbedingungen](https://opencode.ai/legal/terms-of-service) beschränken den gehosteten Dienst auf die eigene interne Nutzung. Für die Bereitstellung an Dritte verlangen sie eine schriftliche Freigabe. Unser Aufbau bleibt deshalb ein privater Workspace mit einem Benutzer, kein öffentliches Gratis-KI-Angebot.

Lies die [aktuellen Bedingungen und Modellhinweise](https://opencode.ai/docs/console/models/). Wenn die Zulässigkeit deines eigenen gehosteten Frontends unklar ist, kläre sie bei OpenCode. Erst nach dieser Prüfung setzt du bei `web`:

```text
OPENCODE_FREE_TERMS_VERIFIED=true
```

Der Schalter ist eine Dokumentation deiner Prüfung, keine Erlaubnis des Anbieters. Ohne ihn bleibt die Modellnutzung gesperrt.

## 6. Anmelden und bauen

Öffne deine Web-Domain und melde dich mit `APP_LOGIN_PASSWORD` an. Unter **Model management → Refresh** werden aktuell erkannte Gratis-Modelle angezeigt. DeepSeek V4.1 Flash wird bevorzugt, wenn es verfügbar und als kostenlos ausgewiesen ist.

Starte im **Plan**-Modus, beschreibe dein Projekt und lies den Plan. Wechsle dann zu **Build** und bestätige die angezeigten Datei- oder Befehlsaktionen einzeln. Über das Panel-Symbol rechts oben öffnest du Dateien, Editor, Terminal, Änderungen und Vorschau.

Eine Live-Vorschau für einen gestarteten Entwicklungsserver benötigt eine eigene, getrennte HTTPS-Vorschauadresse (`PROJECT_PREVIEW_URL`). HTML-Dateien lassen sich direkt im isolierten Vorschaufenster ansehen. Ein gestarteter Server wird nicht automatisch öffentlich freigegeben.

Bei Fehlern stehen Diagnose, Modellgrenzen und Sicherheitshinweise im [README](README.md). Prüfe außerdem die [GitHub-Tests](https://github.com/jontehettesheimer5-collab/particle-rose/actions?query=branch%3Acinder-code).
