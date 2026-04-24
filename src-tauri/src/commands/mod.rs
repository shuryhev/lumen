//! Comandos Tauri — cada módulo equivale a una sección del backend Express
//! antiguo (server/routes/*.js).

pub mod config;
pub mod auth;
pub mod projects;
pub mod env_vars;
pub mod files;
pub mod activity;
pub mod system;
pub mod backup;
pub mod usage;
pub mod mcps;
pub mod agents;
pub mod chat;
pub mod native;
pub mod import;
pub mod ai_bridge_cmd;
pub mod voice;
pub mod screenshot;
pub mod cron;
pub mod collab;
pub mod security;
