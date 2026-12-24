# LittleBit-2 for Qwen4-35B-A3B: site and browser demo

Built files for https://maci0.github.io/qwen4-lb2-demo/

- `index.html`: how the runtime works, with measured speed, memory and accuracy.
- `demo/`: the inference engine compiled to WebAssembly, with a WebGPU backend.

The demo page has a self-test that needs no download. It checks the engine in your browser on a very
small random model. To generate text you need a folder written by `lb2 export`: the trained student
weights are not published. Files are read in the browser and are not uploaded.

The files here are generated. Changes made in this repository are overwritten by the next build.

## License

Apache License 2.0, see [LICENSE](LICENSE). The licenses of the code compiled into the WebAssembly file
are in [demo/pkg/third-party-licenses.txt](demo/pkg/third-party-licenses.txt) (Rust crates) and
[demo/pkg/rust-library-licenses.html](demo/pkg/rust-library-licenses.html) (Rust standard library).
three.js, which draws the front page background, is MIT licensed: [vendor/three.LICENSE.txt](vendor/three.LICENSE.txt).
