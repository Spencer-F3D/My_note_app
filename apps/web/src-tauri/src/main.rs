// Windows release 版本不顯示主控台視窗
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    noteapp_lib::run()
}
