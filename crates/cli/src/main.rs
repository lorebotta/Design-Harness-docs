fn main() {
    std::process::exit(design_harness_runtime::run_cli(
        std::env::args_os().skip(1).collect(),
    ))
}
