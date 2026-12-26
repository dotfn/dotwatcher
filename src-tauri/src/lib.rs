use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

mod backup;

fn resolve_db_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("No se pudo resolver app_data_dir: {}", e))?;
    fs::create_dir_all(&dir)
        .map_err(|e| format!("No se pudo crear el directorio de datos: {}", e))?;
    Ok(dir.join("dotwatcher_vault.json"))
}

#[tauri::command]
fn load_vault(app: AppHandle) -> Result<Option<String>, String> {
    let path = resolve_db_path(&app)?;
    if !path.exists() {
        return Ok(None);
    }
    let content = fs::read_to_string(&path)
        .map_err(|e| format!("Error leyendo archivo local: {}", e))?;
    Ok(Some(content))
}

#[tauri::command]
fn save_vault(app: AppHandle, payload: String) -> Result<String, String> {
    let path = resolve_db_path(&app)?;
    let tmp_path = path.with_extension("json.tmp");
    fs::write(&tmp_path, payload.as_bytes())
        .map_err(|e| format!("Error escribiendo archivo temporal: {}", e))?;
    fs::rename(&tmp_path, &path)
        .map_err(|e| format!("Error guardando base de datos local: {}", e))?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
fn get_vault_path(app: AppHandle) -> Result<String, String> {
    let path = resolve_db_path(&app)?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
fn export_vault(app: AppHandle, filename: String, payload: String) -> Result<Option<String>, String> {
    let safe_name = Path::new(&filename)
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|n| !n.trim().is_empty())
        .unwrap_or("dotwatcher-backup.json");

    #[cfg(target_os = "macos")]
    {
        let escaped_name = safe_name.replace('\\', "\\\\").replace('"', "\\\"");
        let script = format!(
            "POSIX path of (choose file name with prompt \"Guardar respaldo JSON\" default name \"{}\" default location (path to downloads folder))",
            escaped_name
        );
        if let Ok(output) = Command::new("osascript").args(["-e", &script]).output() {
            if output.status.success() {
                let chosen = String::from_utf8_lossy(&output.stdout).trim().to_string();
                if !chosen.is_empty() {
                    fs::write(&chosen, payload.as_bytes())
                        .map_err(|e| format!("Error exportando respaldo JSON: {}", e))?;
                    return Ok(Some(chosen));
                }
            } else {
                let stderr = String::from_utf8_lossy(&output.stderr).to_lowercase();
                if stderr.contains("-128") || stderr.contains("cancel") {
                    return Ok(None);
                }
            }
        }
    }

    let dir = app
        .path()
        .download_dir()
        .or_else(|_| app.path().app_data_dir())
        .map_err(|e| format!("No se pudo resolver la carpeta de descargas: {}", e))?;
    fs::create_dir_all(&dir)
        .map_err(|e| format!("No se pudo crear la carpeta de destino: {}", e))?;

    let mut dest = dir.join(safe_name);
    if dest.exists() {
        let stem = Path::new(safe_name)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("dotwatcher-backup");
        let ext = Path::new(safe_name)
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("json");
        let mut idx = 1;
        while dest.exists() {
            dest = dir.join(format!("{}-{}.{}", stem, idx, ext));
            idx += 1;
        }
    }

    fs::write(&dest, payload.as_bytes())
        .map_err(|e| format!("Error exportando respaldo JSON: {}", e))?;
    Ok(Some(dest.to_string_lossy().to_string()))
}

#[tauri::command]
fn reveal_in_explorer(path: String) -> Result<(), String> {
    let target = Path::new(&path);
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .args(["-R", &path])
            .spawn()
            .map_err(|e| format!("No se pudo abrir Finder: {}", e))?;
        let _ = target;
        return Ok(());
    }
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .arg(format!("/select,{}", path))
            .spawn()
            .map_err(|e| format!("No se pudo abrir el explorador: {}", e))?;
        let _ = target;
        return Ok(());
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let dir = target.parent().unwrap_or(target);
        Command::new("xdg-open")
            .arg(dir)
            .spawn()
            .map_err(|e| format!("No se pudo abrir el explorador: {}", e))?;
        return Ok(());
    }
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct DetectedLocalProvider {
    provider: String,
    label: String,
    endpoint_url: String,
    available: bool,
    models: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct AiChatMessage {
    role: String,
    content: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AiChatRequest {
    provider: String,
    endpoint_url: String,
    api_key: String,
    model: String,
    messages: Vec<AiChatMessage>,
    temperature: Option<f32>,
    json_mode: Option<bool>,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct AiChatResponse {
    content: String,
    reasoning: Option<String>,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct AiStreamChunkEvent {
    stream_id: String,
    kind: String, // "reasoning" | "content" | "done" | "error"
    delta: Option<String>,
    error: Option<String>,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct OllamaPullProgress {
    model: String,
    status: String,
    completed: Option<u64>,
    total: Option<u64>,
}

fn normalize_base_url(raw: &str, default_url: &str) -> String {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        default_url.to_string()
    } else {
        trimmed.to_string()
    }
}

fn openai_chat_url(provider: &str, endpoint_url: &str) -> String {
    let default = match provider {
        "ollama" => "http://127.0.0.1:11434",
        "lmstudio" => "http://127.0.0.1:1234/v1",
        "openrouter" => "https://openrouter.ai/api/v1",
        "gemini" => "https://generativelanguage.googleapis.com/v1beta/openai",
        _ => "https://api.openai.com/v1",
    };
    let base = normalize_base_url(endpoint_url, default);
    if base.ends_with("/chat/completions") {
        base
    } else if base.ends_with("/v1")
        || (provider == "openrouter" && base.ends_with("/api/v1"))
        || base.ends_with("/openai")
    {
        format!("{}/chat/completions", base)
    } else {
        format!("{}/v1/chat/completions", base)
    }
}

fn openai_models_url(provider: &str, endpoint_url: &str) -> String {
    let default = match provider {
        "ollama" => "http://127.0.0.1:11434",
        "lmstudio" => "http://127.0.0.1:1234/v1",
        "openrouter" => "https://openrouter.ai/api/v1",
        "gemini" => "https://generativelanguage.googleapis.com/v1beta/openai",
        _ => "https://api.openai.com/v1",
    };
    let base = normalize_base_url(endpoint_url, default);
    if base.ends_with("/models") {
        base
    } else if base.ends_with("/v1")
        || (provider == "openrouter" && base.ends_with("/api/v1"))
        || base.ends_with("/openai")
    {
        format!("{}/models", base)
    } else {
        format!("{}/v1/models", base)
    }
}

#[tauri::command]
async fn detect_local_ai_providers() -> Result<Vec<DetectedLocalProvider>, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_millis(1600))
        .build()
        .map_err(|e| format!("Error creando cliente HTTP: {}", e))?;

    let mut results = Vec::new();

    // Probe Ollama (11434)
    let ollama_url = "http://127.0.0.1:11434";
    let mut ollama_models = Vec::new();
    let mut ollama_ok = false;
    if let Ok(resp) = client.get(format!("{}/api/tags", ollama_url)).send().await {
        if resp.status().is_success() {
            ollama_ok = true;
            if let Ok(json) = resp.json::<serde_json::Value>().await {
                if let Some(arr) = json.get("models").and_then(|v| v.as_array()) {
                    for m in arr {
                        if let Some(name) = m.get("name").and_then(|v| v.as_str()) {
                            ollama_models.push(name.to_string());
                        }
                    }
                }
            }
        }
    }
    results.push(DetectedLocalProvider {
        provider: "ollama".to_string(),
        label: "Ollama (Local)".to_string(),
        endpoint_url: ollama_url.to_string(),
        available: ollama_ok,
        models: ollama_models,
    });

    // Probe LM Studio (1234)
    let lms_url = "http://127.0.0.1:1234/v1";
    let mut lms_models = Vec::new();
    let mut lms_ok = false;
    if let Ok(resp) = client.get(format!("{}/models", lms_url)).send().await {
        if resp.status().is_success() {
            lms_ok = true;
            if let Ok(json) = resp.json::<serde_json::Value>().await {
                if let Some(arr) = json.get("data").and_then(|v| v.as_array()) {
                    for m in arr {
                        if let Some(id) = m.get("id").and_then(|v| v.as_str()) {
                            lms_models.push(id.to_string());
                        }
                    }
                }
            }
        }
    }
    results.push(DetectedLocalProvider {
        provider: "lmstudio".to_string(),
        label: "LM Studio (Local)".to_string(),
        endpoint_url: lms_url.to_string(),
        available: lms_ok,
        models: lms_models,
    });

    Ok(results)
}

#[tauri::command]
async fn ai_gateway_list_models(
    provider: String,
    endpoint_url: String,
    api_key: String,
) -> Result<Vec<String>, String> {
    if provider == "anthropic" {
        return Ok(vec![
            "claude-sonnet-4-20250514".to_string(),
            "claude-3-7-sonnet-latest".to_string(),
            "claude-3-5-haiku-latest".to_string(),
        ]);
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| format!("Error creando cliente HTTP: {}", e))?;

    if provider == "ollama" {
        let base = normalize_base_url(&endpoint_url, "http://127.0.0.1:11434");
        let resp = client
            .get(format!("{}/api/tags", base))
            .send()
            .await
            .map_err(|e| format!("No se pudo conectar con Ollama: {}", e))?;
        if !resp.status().is_success() {
            return Err(format!("Ollama devolvió HTTP {}", resp.status()));
        }
        let json: serde_json::Value = resp
            .json()
            .await
            .map_err(|e| format!("Respuesta inválida de Ollama: {}", e))?;
        let models = json
            .get("models")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|m| m.get("name").and_then(|v| v.as_str()).map(String::from))
                    .collect()
            })
            .unwrap_or_default();
        return Ok(models);
    }

    let url = openai_models_url(&provider, &endpoint_url);
    let mut req = client.get(&url);
    if !api_key.trim().is_empty() {
        req = req.bearer_auth(api_key.trim());
    }
    let resp = req
        .send()
        .await
        .map_err(|e| format!("Error consultando modelos: {}", e))?;
    if !resp.status().is_success() {
        return Err(format!("El servidor devolvió HTTP {}", resp.status()));
    }
    let json: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Respuesta JSON inválida: {}", e))?;
    let mut models: Vec<String> = json
        .get("data")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|m| m.get("id").and_then(|v| v.as_str()).map(String::from))
                .collect()
        })
        .unwrap_or_default();
    models.sort();
    Ok(models)
}

#[tauri::command]
async fn ollama_pull_model(
    app: AppHandle,
    endpoint_url: String,
    model: String,
) -> Result<(), String> {
    let base = normalize_base_url(&endpoint_url, "http://127.0.0.1:11434");
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| format!("Error creando cliente HTTP: {}", e))?;

    let resp = client
        .post(format!("{}/api/pull", base))
        .json(&serde_json::json!({
            "name": model.trim(),
            "stream": true
        }))
        .send()
        .await
        .map_err(|e| format!("No se pudo conectar con Ollama para descargar: {}", e))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("Ollama error ({}): {}", status, body));
    }

    let mut stream = resp.bytes_stream();
    let mut buffer = String::new();

    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res.map_err(|e| format!("Error leyendo descarga: {}", e))?;
        buffer.push_str(&String::from_utf8_lossy(&chunk));

        while let Some(newline_idx) = buffer.find('\n') {
            let line = buffer[..newline_idx].trim().to_string();
            buffer.drain(..=newline_idx);
            if line.is_empty() {
                continue;
            }
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(&line) {
                if let Some(err_msg) = val.get("error").and_then(|v| v.as_str()) {
                    return Err(err_msg.to_string());
                }
                let status = val
                    .get("status")
                    .and_then(|v| v.as_str())
                    .unwrap_or("descargando")
                    .to_string();
                let completed = val.get("completed").and_then(|v| v.as_u64());
                let total = val.get("total").and_then(|v| v.as_u64());
                let _ = app.emit(
                    "ai-pull-progress",
                    OllamaPullProgress {
                        model: model.clone(),
                        status,
                        completed,
                        total,
                    },
                );
            }
        }
    }

    Ok(())
}

fn split_think_tags(raw: &str) -> (String, Option<String>) {
    if let (Some(start), Some(end)) = (raw.find("<think>"), raw.find("</think>")) {
        if end > start {
            let think_text = raw[start + 7..end].trim().to_string();
            let before = raw[..start].trim();
            let after = raw[end + 8..].trim();
            let cleaned = format!("{} {}", before, after).trim().to_string();
            return (
                cleaned,
                if think_text.is_empty() {
                    None
                } else {
                    Some(think_text)
                },
            );
        }
    }
    (raw.to_string(), None)
}

#[tauri::command]
async fn ai_gateway_chat(request: AiChatRequest) -> Result<AiChatResponse, String> {
    let model = request.model.trim();
    if model.is_empty() {
        return Err("Selecciona o escribe un modelo de IA en Configuración.".to_string());
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| format!("Error creando cliente HTTP: {}", e))?;

    let temperature = request.temperature.unwrap_or(0.7);

    if request.provider == "anthropic" {
        let api_key = request.api_key.trim();
        if api_key.is_empty() {
            return Err("Falta la API Key de Anthropic en Configuración.".to_string());
        }
        let base = normalize_base_url(&request.endpoint_url, "https://api.anthropic.com");
        let url = if base.ends_with("/v1/messages") {
            base
        } else if base.ends_with("/v1") {
            format!("{}/messages", base)
        } else {
            format!("{}/v1/messages", base)
        };

        let mut system_parts = Vec::new();
        let mut msgs = Vec::new();
        for m in &request.messages {
            if m.role == "system" {
                system_parts.push(m.content.clone());
            } else {
                msgs.push(serde_json::json!({
                    "role": if m.role == "assistant" { "assistant" } else { "user" },
                    "content": m.content
                }));
            }
        }

        let mut body = serde_json::json!({
            "model": model,
            "max_tokens": 1600,
            "temperature": temperature,
            "messages": msgs
        });
        if !system_parts.is_empty() {
            body["system"] = serde_json::Value::String(system_parts.join("\n\n"));
        }

        let resp = client
            .post(&url)
            .header("x-api-key", api_key)
            .header("anthropic-version", "2023-06-01")
            .header("content-type", "application/json")
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("Error conectando con Anthropic: {}", e))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let err_body = resp.text().await.unwrap_or_default();
            return Err(format!("Anthropic error ({}): {}", status, err_body));
        }

        let json: serde_json::Value = resp
            .json()
            .await
            .map_err(|e| format!("Respuesta inválida de Anthropic: {}", e))?;

        let text = json
            .get("content")
            .and_then(|c| c.as_array())
            .and_then(|arr| arr.first())
            .and_then(|item| item.get("text"))
            .and_then(|t| t.as_str())
            .unwrap_or("")
            .to_string();

        if text.is_empty() {
            return Err("El modelo devolvió una respuesta vacía.".to_string());
        }
        return Ok(AiChatResponse {
            content: text,
            reasoning: None,
        });
    }

    // OpenAI-compatible gateway (Ollama, LM Studio, OpenAI, OpenRouter, Custom)
    let url = openai_chat_url(&request.provider, &request.endpoint_url);
    let requires_key = matches!(
        request.provider.as_str(),
        "openai" | "openrouter" | "gemini"
    );
    if requires_key && request.api_key.trim().is_empty() {
        return Err(format!(
            "Falta la API Key para {} en Configuración.",
            request.provider
        ));
    }

    let mut body = serde_json::json!({
        "model": model,
        "temperature": temperature,
        "messages": request.messages.iter().map(|m| serde_json::json!({
            "role": m.role,
            "content": m.content
        })).collect::<Vec<_>>()
    });
    if request.json_mode.unwrap_or(false) {
        body["response_format"] = serde_json::json!({ "type": "json_object" });
    }
    if request.provider == "ollama" {
        body["options"] = serde_json::json!({ "num_ctx": 8192 });
    }

    let mut req = client
        .post(&url)
        .header("content-type", "application/json")
        .json(&body);

    if !request.api_key.trim().is_empty() {
        req = req.bearer_auth(request.api_key.trim());
    }
    if request.provider == "openrouter" {
        req = req.header("X-Title", "DotWatcher");
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("No se pudo conectar con el proveedor de IA: {}", e))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let err_body = resp.text().await.unwrap_or_default();
        return Err(format!("Error del proveedor ({}): {}", status, err_body));
    }

    let json: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Respuesta JSON inválida del modelo: {}", e))?;

    let message_obj = json
        .get("choices")
        .and_then(|c| c.as_array())
        .and_then(|arr| arr.first())
        .and_then(|choice| choice.get("message"));

    let raw_text = message_obj
        .and_then(|msg| msg.get("content"))
        .and_then(|c| c.as_str())
        .unwrap_or("")
        .to_string();

    let native_reasoning = message_obj
        .and_then(|msg| msg.get("reasoning").or_else(|| msg.get("reasoning_content")))
        .and_then(|r| r.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let (cleaned_text, tag_reasoning) = split_think_tags(&raw_text);
    let text = if cleaned_text.is_empty() {
        raw_text
    } else {
        cleaned_text
    };

    if text.is_empty() {
        return Err("El modelo devolvió una respuesta vacía.".to_string());
    }

    Ok(AiChatResponse {
        content: text,
        reasoning: native_reasoning.or(tag_reasoning),
    })
}

#[tauri::command]
async fn ai_gateway_chat_stream(
    app: AppHandle,
    stream_id: String,
    request: AiChatRequest,
) -> Result<AiChatResponse, String> {
    let model = request.model.trim();
    if model.is_empty() {
        return Err("Selecciona o escribe un modelo de IA en Configuración.".to_string());
    }

    // Anthropic uses non-streaming adapter and emits final chunks uniformly
    if request.provider == "anthropic" {
        let res = ai_gateway_chat(request).await?;
        if let Some(ref r) = res.reasoning {
            let _ = app.emit(
                "ai-chat-stream",
                AiStreamChunkEvent {
                    stream_id: stream_id.clone(),
                    kind: "reasoning".to_string(),
                    delta: Some(r.clone()),
                    error: None,
                },
            );
        }
        let _ = app.emit(
            "ai-chat-stream",
            AiStreamChunkEvent {
                stream_id: stream_id.clone(),
                kind: "content".to_string(),
                delta: Some(res.content.clone()),
                error: None,
            },
        );
        let _ = app.emit(
            "ai-chat-stream",
            AiStreamChunkEvent {
                stream_id,
                kind: "done".to_string(),
                delta: None,
                error: None,
            },
        );
        return Ok(res);
    }

    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| format!("Error creando cliente HTTP: {}", e))?;

    let temperature = request.temperature.unwrap_or(0.6);
    let url = openai_chat_url(&request.provider, &request.endpoint_url);
    let requires_key = matches!(
        request.provider.as_str(),
        "openai" | "openrouter" | "gemini"
    );
    if requires_key && request.api_key.trim().is_empty() {
        return Err(format!(
            "Falta la API Key para {} en Configuración.",
            request.provider
        ));
    }

    let mut body = serde_json::json!({
        "model": model,
        "temperature": temperature,
        "stream": true,
        "messages": request.messages.iter().map(|m| serde_json::json!({
            "role": m.role,
            "content": m.content
        })).collect::<Vec<_>>()
    });
    if request.json_mode.unwrap_or(false) {
        body["response_format"] = serde_json::json!({ "type": "json_object" });
    }
    if request.provider == "ollama" {
        body["options"] = serde_json::json!({ "num_ctx": 8192 });
    }

    let mut req = client
        .post(&url)
        .header("content-type", "application/json")
        .json(&body);

    if !request.api_key.trim().is_empty() {
        req = req.bearer_auth(request.api_key.trim());
    }
    if request.provider == "openrouter" {
        req = req.header("X-Title", "DotWatcher");
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("No se pudo conectar con el proveedor de IA: {}", e))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let err_body = resp.text().await.unwrap_or_default();
        return Err(format!("Error del proveedor ({}): {}", status, err_body));
    }

    let mut stream = resp.bytes_stream();
    let mut buffer = String::new();
    let mut full_content = String::new();
    let mut full_reasoning = String::new();

    let mut process_sse_line = |line: &str| {
        let trimmed = line.trim();
        if trimmed.is_empty() || !trimmed.starts_with("data:") {
            return;
        }
        let payload_str = trimmed.trim_start_matches("data:").trim();
        if payload_str == "[DONE]" {
            return;
        }
        if let Ok(val) = serde_json::from_str::<serde_json::Value>(payload_str) {
            let delta = val
                .get("choices")
                .and_then(|c| c.as_array())
                .and_then(|arr| arr.first())
                .and_then(|choice| choice.get("delta"));

            if let Some(d) = delta {
                if let Some(r_delta) = d
                    .get("reasoning")
                    .or_else(|| d.get("reasoning_content"))
                    .and_then(|v| v.as_str())
                {
                    if !r_delta.is_empty() {
                        full_reasoning.push_str(r_delta);
                        let _ = app.emit(
                            "ai-chat-stream",
                            AiStreamChunkEvent {
                                stream_id: stream_id.clone(),
                                kind: "reasoning".to_string(),
                                delta: Some(r_delta.to_string()),
                                error: None,
                            },
                        );
                    }
                }
                if let Some(c_delta) = d.get("content").and_then(|v| v.as_str()) {
                    if !c_delta.is_empty() {
                        full_content.push_str(c_delta);
                        let _ = app.emit(
                            "ai-chat-stream",
                            AiStreamChunkEvent {
                                stream_id: stream_id.clone(),
                                kind: "content".to_string(),
                                delta: Some(c_delta.to_string()),
                                error: None,
                            },
                        );
                    }
                }
            }
        }
    };

    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res.map_err(|e| format!("Error leyendo stream: {}", e))?;
        buffer.push_str(&String::from_utf8_lossy(&chunk));

        while let Some(newline_idx) = buffer.find('\n') {
            let line = buffer[..newline_idx].to_string();
            buffer.drain(..=newline_idx);
            process_sse_line(&line);
        }
    }

    if !buffer.trim().is_empty() {
        process_sse_line(&buffer);
    }

    let (cleaned_text, tag_reasoning) = split_think_tags(&full_content);
    let final_text = if cleaned_text.is_empty() {
        full_content
    } else {
        cleaned_text
    };
    let final_reasoning = if !full_reasoning.trim().is_empty() {
        Some(full_reasoning.trim().to_string())
    } else {
        tag_reasoning
    };

    let _ = app.emit(
        "ai-chat-stream",
        AiStreamChunkEvent {
            stream_id,
            kind: "done".to_string(),
            delta: None,
            error: None,
        },
    );

    if final_text.is_empty() {
        return Err("El modelo devolvió una respuesta vacía.".to_string());
    }

    Ok(AiChatResponse {
        content: final_text,
        reasoning: final_reasoning,
    })
}

fn resolve_ai_log_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("No se pudo resolver app_data_dir: {}", e))?;
    fs::create_dir_all(&dir)
        .map_err(|e| format!("No se pudo crear el directorio de datos: {}", e))?;
    Ok(dir.join("ai_gateway.jsonl"))
}

#[tauri::command]
fn append_ai_log(app: AppHandle, entry: String) -> Result<(), String> {
    let path = resolve_ai_log_path(&app)?;
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|e| format!("No se pudo abrir ai_gateway.jsonl: {}", e))?;
    writeln!(file, "{}", entry)
        .map_err(|e| format!("No se pudo escribir en ai_gateway.jsonl: {}", e))?;
    Ok(())
}

#[tauri::command]
fn get_ai_log_path(app: AppHandle) -> Result<String, String> {
    let path = resolve_ai_log_path(&app)?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("https://") || trimmed.starts_with("http://")) {
        return Err("Solo se permiten URLs http:// o https://".to_string());
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(trimmed)
            .spawn()
            .map_err(|e| format!("No se pudo abrir el navegador: {}", e))?;
        return Ok(());
    }
    #[cfg(target_os = "windows")]
    {
        Command::new("cmd")
            .args(["/C", "start", "", trimmed])
            .spawn()
            .map_err(|e| format!("No se pudo abrir el navegador: {}", e))?;
        return Ok(());
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        Command::new("xdg-open")
            .arg(trimmed)
            .spawn()
            .map_err(|e| format!("No se pudo abrir el navegador: {}", e))?;
        return Ok(());
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            load_vault,
            save_vault,
            get_vault_path,
            export_vault,
            reveal_in_explorer,
            detect_local_ai_providers,
            ai_gateway_list_models,
            ollama_pull_model,
            ai_gateway_chat,
            ai_gateway_chat_stream,
            append_ai_log,
            get_ai_log_path,
            open_external_url,
            backup::backup_get_status,
            backup::backup_update_config,
            backup::backup_run,
            backup::backup_read_file,
            backup::backup_create_restore_point
        ])
        .run(tauri::generate_context!())
        .expect("error while running DotWatcher tauri application");
}
