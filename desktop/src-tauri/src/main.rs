#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! RSS Folio's thin Tauri shell.
//!
//! Business logic stays in TypeScript. Rust only provides two generic
//! bridges: SQLite for Drizzle and HTTP fetching for the webview (which is
//! subject to CORS for arbitrary RSS hosts).

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;

use rusqlite::{ffi, params_from_iter, types::Value as Sql, types::ValueRef, Connection};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value as Json};
use tauri::{Manager, State};

const MAX_HTTP_BYTES: usize = 5_000_000;

struct Db(Mutex<Connection>);

type Rows = Vec<Map<String, Json>>;

#[derive(Deserialize)]
struct Statement {
    sql: String,
    params: Vec<Json>,
}

#[derive(Deserialize)]
struct Migration {
    name: String,
    sql: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct HttpFetchResponse {
    url: String,
    status: u16,
    status_text: String,
    headers: HashMap<String, String>,
    body: String,
}

/// Formats errors like Cloudflare D1 does, so D1-shaped clients can read
/// familiar constraint codes.
fn d1_error(e: rusqlite::Error) -> String {
    if let rusqlite::Error::SqliteFailure(code, message) = &e {
        let message = message.clone().unwrap_or_else(|| code.to_string());
        let extended = match code.extended_code.into() {
            ffi::SQLITE_CONSTRAINT_FOREIGNKEY => "SQLITE_CONSTRAINT_FOREIGNKEY",
            ffi::SQLITE_CONSTRAINT_UNIQUE => "SQLITE_CONSTRAINT_UNIQUE",
            ffi::SQLITE_CONSTRAINT_PRIMARYKEY => "SQLITE_CONSTRAINT_PRIMARYKEY",
            ffi::SQLITE_CONSTRAINT_NOTNULL => "SQLITE_CONSTRAINT_NOTNULL",
            ffi::SQLITE_CONSTRAINT_CHECK => "SQLITE_CONSTRAINT_CHECK",
            _ => return message,
        };
        return format!("D1_ERROR: {message}: SQLITE_CONSTRAINT (extended: {extended})");
    }
    e.to_string()
}

fn to_sql(value: Json) -> Result<Sql, String> {
    Ok(match value {
        Json::Null => Sql::Null,
        Json::Bool(b) => Sql::Integer(b.into()),
        Json::Number(n) => match n.as_i64() {
            Some(i) => Sql::Integer(i),
            None => Sql::Real(n.as_f64().ok_or("number out of range")?),
        },
        Json::String(s) => Sql::Text(s),
        // Uint8Array arrives over IPC as an array of numbers.
        bytes @ Json::Array(_) => {
            Sql::Blob(serde_json::from_value(bytes).map_err(|e| e.to_string())?)
        }
        Json::Object(_) => return Err("cannot bind an object".into()),
    })
}

fn to_json(value: ValueRef) -> Json {
    match value {
        ValueRef::Null => Json::Null,
        ValueRef::Integer(i) => i.into(),
        ValueRef::Real(f) => f.into(),
        ValueRef::Text(t) => String::from_utf8_lossy(t).into(),
        ValueRef::Blob(b) => b.into(),
    }
}

fn query(conn: &Connection, sql: &str, params: Vec<Json>) -> Result<Rows, String> {
    let params = params.into_iter().map(to_sql).collect::<Result<Vec<_>, _>>()?;
    let mut statement = conn.prepare_cached(sql).map_err(d1_error)?;

    if statement.column_count() == 0 {
        statement
            .execute(params_from_iter(params))
            .map_err(d1_error)?;
        return Ok(Vec::new());
    }

    let names: Vec<String> = statement
        .column_names()
        .into_iter()
        .map(String::from)
        .collect();
    let rows = statement
        .query_map(params_from_iter(params), |row| {
            names
                .iter()
                .enumerate()
                .map(|(i, name)| Ok((name.clone(), to_json(row.get_ref(i)?))))
                .collect()
        })
        .map_err(d1_error)?;
    rows.collect::<Result<_, _>>().map_err(d1_error)
}

/// Runs statements in one transaction and returns each statement's rows.
#[tauri::command(async)]
fn db_run(db: State<Db>, statements: Vec<Statement>) -> Result<Vec<Rows>, String> {
    let mut conn = db.0.lock().map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(d1_error)?;
    let results = statements
        .into_iter()
        .map(|s| query(&tx, &s.sql, s.params))
        .collect::<Result<_, _>>()?;
    tx.commit().map_err(d1_error)?;
    Ok(results)
}

/// Runs the migrations this database has not seen yet, in one transaction.
#[tauri::command(async)]
fn db_migrate(db: State<Db>, migrations: Vec<Migration>) -> Result<Vec<String>, String> {
    let _ = std::fs::write("/tmp/opencode/tauri-migrate.log", format!("called with {} migrations\n", migrations.len()));
    let mut conn = db.0.lock().map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(d1_error)?;
    tx.execute_batch("create table if not exists _migrations (name text primary key) strict")
        .map_err(d1_error)?;
    let mut ran = vec![];
    for m in migrations {
        let new = tx
            .execute(
                "insert or ignore into _migrations (name) values (?1)",
                [&m.name],
            )
            .map_err(d1_error)?;
        if new == 1 {
            tx.execute_batch(&m.sql)
                .map_err(|e| { eprintln!("db_migrate {} failed: {}", m.name, e); format!("{}: {}", m.name, d1_error(e)) })?;
            ran.push(m.name);
        }
    }
    tx.commit().map_err(|e| { eprintln!("db_migrate commit error: {e}"); d1_error(e) })?;
    eprintln!("db_migrate done: {:?}", ran);
    Ok(ran)
}

/// Fetches a feed URL from Rust so the webview is not limited by CORS.
#[tauri::command(async)]
async fn http_fetch(
    url: String,
    headers: HashMap<String, String>,
) -> Result<HttpFetchResponse, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::limited(10))
        .build()
        .map_err(|e| e.to_string())?;

    let mut request = client.get(&url);
    for (name, value) in headers {
        let header_name =
            reqwest::header::HeaderName::from_bytes(name.as_bytes()).map_err(|e| e.to_string())?;
        let header_value =
            reqwest::header::HeaderValue::from_str(&value).map_err(|e| e.to_string())?;
        request = request.header(header_name, header_value);
    }

    let response = request.send().await.map_err(|e| {
        if e.is_timeout() {
            "The server took too long to answer".to_string()
        } else {
            e.to_string()
        }
    })?;

    let status = response.status();
    let final_url = response.url().to_string();
    let mut response_headers = HashMap::new();
    for (name, value) in response.headers() {
        if let Ok(value) = value.to_str() {
            response_headers.insert(name.as_str().to_ascii_lowercase(), value.to_string());
        }
    }

    if let Some(length) = response.content_length() {
        if length as usize > MAX_HTTP_BYTES {
            return Err("The feed is too large".into());
        }
    }

    let bytes = response.bytes().await.map_err(|e| e.to_string())?;
    if bytes.len() > MAX_HTTP_BYTES {
        return Err("The feed is too large".into());
    }

    Ok(HttpFetchResponse {
        url: final_url,
        status: status.as_u16(),
        status_text: status.canonical_reason().unwrap_or("").to_string(),
        headers: response_headers,
        body: String::from_utf8_lossy(&bytes).into_owned(),
    })
}

/// Opens an http(s) URL in the user's default browser.
#[tauri::command]
fn open_external(url: String) -> Result<(), String> {
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return Err("only http(s) URLs can be opened".into());
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(&url)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&url)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", "", &url])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn write_log(message: String) {
    use std::io::Write;
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open("/tmp/opencode/desktop.log") {
        let _ = writeln!(f, "{}", message);
    }
}

fn main() {
    let _ = std::fs::write("/tmp/opencode/tauri-main.log", "main started\n");
    tauri::Builder::default()
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let conn = Connection::open(dir.join("rssfolio.sqlite"))?;
            conn.execute_batch("pragma journal_mode = wal; pragma foreign_keys = on;")?;
            app.manage(Db(Mutex::new(conn)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![db_run, db_migrate, http_fetch, open_external, write_log])
        .run(tauri::generate_context!())
        .expect("failed to start RSS Folio");
}
