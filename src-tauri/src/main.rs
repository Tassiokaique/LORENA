// Impede a abertura de janela de prompt de comando (console) no Windows (tanto em debug quanto em produção)
#![windows_subsystem = "windows"]

fn main() {
  dralorenadourado_lib::run();
}
