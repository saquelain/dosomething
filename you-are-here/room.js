// Draws one moment of the room: give it the numbers, it fills the canvas.
(function () {
  'use strict';

  const { shaders } = globalThis.YouAreHere;
  const { PROBES } = shaders;

  class Room {
    constructor(canvas) {
      this.canvas = canvas;
      const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
      if (!gl) throw new Error('no WebGL 2');
      if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('no float targets');
      this.gl = gl;
      this.quick = gl.getExtension('KHR_parallel_shader_compile');
      this.programs = {};
      for (const name of ['probes', 'view', 'print']) this.programs[name] = this.begin(shaders.corner, shaders[name]);
      gl.bindVertexArray(gl.createVertexArray());
      this.noise = this.makeNoise();
      this.grid = [0, 1].map(() => this.target(PROBES.width, PROBES.height, 3));
      this.reset();
    }

    begin(vertex, fragment) {
      const { gl } = this;
      const program = gl.createProgram();
      const parts = [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]].map(([type, source]) => {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
        return shader;
      });
      gl.linkProgram(program);
      return { program, parts, at: new Map() };
    }

    /** Compiling takes a moment; the page can carry on until this is true. */
    ready() {
      const { gl, quick } = this;
      const all = Object.values(this.programs);
      if (quick && !all.every((p) => gl.getProgramParameter(p.program, quick.COMPLETION_STATUS_KHR))) return false;
      for (const p of all) {
        if (gl.getProgramParameter(p.program, gl.LINK_STATUS)) continue;
        throw new Error(p.parts.map((s) => gl.getShaderInfoLog(s)).join('\n') || gl.getProgramInfoLog(p.program) || 'could not link');
      }
      return true;
    }

    reset() {
      this.gathered = 0; // how many rounds of light have been collected
    }

    makeNoise() {
      const { gl } = this;
      const n = 256;
      const data = new Uint8Array(n * n * 4);
      let s = 12345;
      for (let i = 0; i < data.length; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; data[i] = s >>> 24; }
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      return t;
    }

    target(width, height, count = 1, mips = false) {
      const { gl } = this;
      const frame = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      const textures = [];
      for (let i = 0; i < count; i++) {
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texStorage2D(gl.TEXTURE_2D, mips ? Math.floor(Math.log2(Math.max(width, height))) + 1 : 1, gl.RGBA16F, width, height);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0);
        textures.push(t);
      }
      gl.drawBuffers(textures.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('float targets do not work here');
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return { frame, textures, width, height };
    }

    /**
     * A picture is worked on at its own size and stretched to fit the page.
     * There is a `quick` one for when things move and a `fine` one for when
     * they do not.
     */
    size(name, w, h) {
      const { gl } = this;
      this.pictures ||= {};
      const old = this.pictures[name];
      if (old && old[0].width === w && old[0].height === h) return;
      for (const p of old || []) { p.textures.forEach((t) => gl.deleteTexture(t)); gl.deleteFramebuffer(p.frame); }
      this.pictures[name] = [0, 1].map(() => this.target(w, h, 1, true));
    }

    use(name, values, textures) {
      const { gl } = this;
      const p = this.programs[name];
      gl.useProgram(p.program);
      const where = (key) => {
        if (!p.at.has(key)) p.at.set(key, gl.getUniformLocation(p.program, key));
        return p.at.get(key);
      };
      for (const [key, [type, value]] of Object.entries(values)) {
        const at = where(key);
        if (!at) continue;
        if (type === 'Matrix3fv') gl.uniformMatrix3fv(at, false, value);
        else gl[`uniform${type}`](at, value);
      }
      Object.entries(textures).forEach(([key, texture], i) => {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.uniform1i(where(key), i);
      });
    }

    fill(target, width, height) {
      const { gl } = this;
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.viewport(0, 0, width, height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    things(moment) {
      return { uLamp: ['1fv', moment.lamps], uEye: ['4fv', moment.eyes], uGaze: ['4fv', moment.gazes], uBall: ['4fv', moment.balls] };
    }

    /** Collect a little more of the light that bounces around the room. */
    gather(moment, floor = 0.01) {
      const [from, to] = this.grid;
      this.use('probes', { ...this.things(moment), uFrame: ['1f', this.gathered % 4096], uBlend: ['1f', Math.max(floor, 1 / (this.gathered + 1))] },
        { uNoise: this.noise, uOwn: from.textures[0], uAbove: from.textures[1], uGlow: from.textures[2] });
      this.fill(to.frame, PROBES.width, PROBES.height);
      this.grid.reverse();
      this.gathered += 1;
    }

    /**
     * One more look, averaged with the `count` before it from the same place.
     * `strip` is the part of the height to paint, for sharing one over frames.
     */
    look(name, moment, count, { bounces = 3, steps = 130, strip = [0, 1] } = {}) {
      const { gl } = this;
      const [from, to] = this.pictures[name];
      const { at, look, zoom, lens, focus } = moment.camera;
      this.use('view', {
        ...this.things(moment),
        uAt: ['3fv', at], uLook: ['Matrix3fv', look], uSize: ['2fv', [to.width, to.height]], uZoom: ['1f', (2 * zoom) / to.height],
        uCount: ['1f', count], uBlend: ['1f', 1 / (count + 1)], uLens: ['1f', lens], uFocus: ['1f', focus],
        uBounces: ['1i', bounces], uSteps: ['1i', steps],
      }, { uNoise: this.noise, uOwn: this.grid[0].textures[0], uAbove: this.grid[0].textures[1], uGlow: this.grid[0].textures[2], uPast: from.textures[0] });
      const [y0, y1] = strip.map((v) => Math.round(v * to.height));
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0, y0, to.width, y1 - y0);
      this.fill(to.frame, to.width, to.height);
      gl.disable(gl.SCISSOR_TEST);
      if (strip[1] < 1) return;
      this.pictures[name].reverse();
      gl.bindTexture(gl.TEXTURE_2D, to.textures[0]);
      gl.generateMipmap(gl.TEXTURE_2D);
    }

    print(name, fade, smooth, time) {
      const { width, height } = this.canvas;
      const [now] = this.pictures[name];
      this.use('print', { uSize: ['2fv', [now.width, now.height]], uOut: ['2fv', [width, height]], uFade: ['1f', fade], uSmooth: ['1f', smooth], uTime: ['1f', time % 10] }, { uPicture: now.textures[0] });
      this.fill(null, width, height);
    }
  }

  globalThis.YouAreHere.Room = Room;
})();
