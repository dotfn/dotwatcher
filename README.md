# DotWatcher

Filmoteca personal de escritorio para organizar **películas, series y anime**, con seguimiento de episodios, colecciones, disponibilidad en streaming por país y un asistente de recomendaciones con IA.

Construida con **Tauri v2**, **React 19**, **TypeScript** y **Rust**, con estética nativa inspirada en Apple TV y Ajustes del Sistema de macOS.

## Características principales

- **100% local y privada:** Toda tu biblioteca, historial y API Keys se guardan únicamente en tu equipo (`dotwatcher_vault.json`), sin servidores externos ni cuentas de terceros.
- **Catálogo en vivo con TheMovieDB (TMDB):** Búsqueda unificada, pósters, episodios por temporada, próximos estrenos y sección *Dónde ver* filtrada por tus plataformas de streaming.
- **Seguimiento de series y anime:** Avanza episodios en 1 clic (`+1 EP`), marca temporadas completas y detecta automáticamente series en emisión.
- **Asistente de IA (BYOK + Local):** Recomendaciones personalizadas según tu historial, favoritas, notas y feedback (`👍`/`👎`), compatible con:
  - **Google AI Studio (Gemini)** *(recomendado · gratuito para empezar)*
  - **OpenAI**, **Anthropic Claude**, **OpenRouter** o cualquier endpoint OpenAI-compatible
  - **IA local 100% offline** con autodetección de **Ollama** (con descarga integrada de modelos) y **LM Studio**
- **Respaldo portátil:** Exporta e importa tu biblioteca completa en formato JSON.
- **Respaldo automático en la nube que elijas:** En *Configuración → Respaldo automático* elegí una carpeta sincronizada (iCloud Drive, Dropbox, Google Drive). DotWatcher guarda ahí una copia por día (`dotwatcher-backup-AAAA-MM-DD.json`), la actualiza cuando cambia tu biblioteca y conserva las últimas N. Las copias no incluyen tus API Keys ni el log de IA, y el vault original nunca sale de tu equipo. Desde ahí también podés restaurar un respaldo, con confirmación y una copia local previa.

---

## Primeros pasos y credenciales

Al abrir DotWatcher por primera vez verás una **guía de inicio (onboarding)** para configurar tus propias credenciales en menos de 2 minutos. También puedes reabrirla o editarlas en cualquier momento desde **Configuración**.

### 1. API Key de TheMovieDB (requerida para buscar y cargar carátulas)
1. Crea una cuenta gratuita en [themoviedb.org](https://www.themoviedb.org/signup).
2. Ve a **[Ajustes → API en TMDB](https://www.themoviedb.org/settings/api)** y solicita una clave personal (Developer).
3. Copia tu **API Key (v3)** o tu **Read Access Token (v4)** y pégala en DotWatcher.

### 2. Credencial de IA (opcional, para el Asistente de recomendaciones)
- **Opción recomendada (nube, gratis para empezar):** Crea una API Key en **[Google AI Studio](https://aistudio.google.com/apikey)** (`AIza…`) y pégala en DotWatcher; el proveedor y modelo de Gemini se configuran automáticamente.
- **Otras APIs:** Pega tu clave de OpenAI (`sk-…`), Anthropic (`sk-ant-…`) u OpenRouter (`sk-or-…`) y se detectará sola.
- **IA local sin API Key:** Abre [Ollama](https://ollama.com/) o [LM Studio](https://lmstudio.ai/) en tu equipo y DotWatcher los detectará automáticamente.

> **Nota sobre privacidad y respaldos:** Al usar *Exportar JSON* en Configuración, el archivo de respaldo incluye tu biblioteca y tus preferencias locales (incluidas tus API Keys). Guarda ese archivo en un lugar privado y no lo compartas públicamente.

---

## Desarrollo local

### Requisitos
- [Node.js](https://nodejs.org/) 20+
- [Rust & Cargo](https://rustup.rs/) (para ejecutar o compilar la app de escritorio Tauri)

### Instalación y ejecución

```bash
npm install
```

- **App de escritorio (Tauri):**
  ```bash
  npm run dev:desktop
  ```
- **Solo interfaz web (Vite):**
  ```bash
  npm run dev
  ```
- **Compilar frontend:**
  ```bash
  npm run build
  ```
- **Generar instalador macOS (`.app` y `.dmg`):**
  ```bash
  npm run build:macos
  ```
