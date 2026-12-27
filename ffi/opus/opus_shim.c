#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#if defined(_WIN32) || defined(_WIN64)
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
typedef HMODULE dyn_lib_t;
static dyn_lib_t open_lib(const char* name) { return LoadLibraryA(name); }
static void* find_sym(dyn_lib_t lib, const char* sym) { return (void*)GetProcAddress(lib, sym); }
static void close_lib(dyn_lib_t lib) { if (lib) FreeLibrary(lib); }
#else
#include <dlfcn.h>
typedef void* dyn_lib_t;
static dyn_lib_t open_lib(const char* name) { return dlopen(name, RTLD_NOW | RTLD_LOCAL); }
static void* find_sym(dyn_lib_t lib, const char* sym) { return dlsym(lib, sym); }
static void close_lib(dyn_lib_t lib) { if (lib) dlclose(lib); }
#endif

typedef struct OpusEncoder OpusEncoder;
typedef struct OpusDecoder OpusDecoder;

typedef OpusEncoder* (*fn_opus_encoder_create)(int32_t Fs, int channels, int application, int* error);
typedef void (*fn_opus_encoder_destroy)(OpusEncoder* st);
typedef int32_t (*fn_opus_encode)(OpusEncoder* st, const int16_t* pcm, int frame_size,
    unsigned char* data, int32_t max_data_bytes);
typedef OpusDecoder* (*fn_opus_decoder_create)(int32_t Fs, int channels, int* error);
typedef void (*fn_opus_decoder_destroy)(OpusDecoder* st);
typedef int (*fn_opus_decode)(OpusDecoder* st, const unsigned char* data, int32_t len,
    int16_t* pcm, int frame_size, int decode_fec);

static dyn_lib_t g_opus_lib = NULL;
static fn_opus_encoder_create g_enc_create = NULL;
static fn_opus_encoder_destroy g_enc_destroy = NULL;
static fn_opus_encode g_encode = NULL;
static fn_opus_decoder_create g_dec_create = NULL;
static fn_opus_decoder_destroy g_dec_destroy = NULL;
static fn_opus_decode g_decode = NULL;

static int32_t bind_symbols(dyn_lib_t lib) {
    fn_opus_encoder_create ec = (fn_opus_encoder_create)find_sym(lib, "opus_encoder_create");
    fn_opus_encoder_destroy ed = (fn_opus_encoder_destroy)find_sym(lib, "opus_encoder_destroy");
    fn_opus_encode en = (fn_opus_encode)find_sym(lib, "opus_encode");
    fn_opus_decoder_create dc = (fn_opus_decoder_create)find_sym(lib, "opus_decoder_create");
    fn_opus_decoder_destroy dd = (fn_opus_decoder_destroy)find_sym(lib, "opus_decoder_destroy");
    fn_opus_decode de = (fn_opus_decode)find_sym(lib, "opus_decode");
    if (!ec || !ed || !en || !dc || !dd || !de) {
        return -2;
    }
    if (g_opus_lib && g_opus_lib != lib) {
        close_lib(g_opus_lib);
    }
    g_opus_lib = lib;
    g_enc_create = ec;
    g_enc_destroy = ed;
    g_encode = en;
    g_dec_create = dc;
    g_dec_destroy = dd;
    g_decode = de;
    return 0;
}

int32_t sanguicord_opus_load(const uint8_t* path, size_t path_len) {
    if (path && path_len > 0) {
        char* cpath = (char*)malloc(path_len + 1);
        if (!cpath) return -1;
        memcpy(cpath, path, path_len);
        cpath[path_len] = '\0';
        dyn_lib_t lib = open_lib(cpath);
        free(cpath);
        if (!lib) return -1;
        int32_t rc = bind_symbols(lib);
        if (rc != 0) close_lib(lib);
        return rc;
    }
    if (g_opus_lib) return 0;
#if defined(_WIN32) || defined(_WIN64)
    const char* candidates[] = { "opus.dll", "libopus-0.dll", "libopus.dll", NULL };
#elif defined(__APPLE__)
    const char* candidates[] = { "libopus.0.dylib", "libopus.dylib", "/opt/homebrew/lib/libopus.dylib", NULL };
#else
    const char* candidates[] = { "libopus.so.0", "libopus.so", NULL };
#endif
    for (int i = 0; candidates[i] != NULL; ++i) {
        dyn_lib_t lib = open_lib(candidates[i]);
        if (lib) {
            int32_t rc = bind_symbols(lib);
            if (rc == 0) return 0;
            close_lib(lib);
        }
    }
    return -1;
}

int32_t sanguicord_opus_is_loaded(void) {
    return g_opus_lib != NULL ? 1 : 0;
}

uint64_t sanguicord_opus_encoder_create(int32_t sample_rate, int32_t channels, int32_t application, int32_t* err_out) {
    if (!g_enc_create) {
        if (err_out) *err_out = -1000;
        return 0;
    }
    int err = 0;
    OpusEncoder* enc = g_enc_create(sample_rate, (int)channels, (int)application, &err);
    if (err_out) *err_out = (int32_t)err;
    return (uint64_t)(uintptr_t)enc;
}

void sanguicord_opus_encoder_destroy(uint64_t handle) {
    if (handle != 0 && g_enc_destroy) {
        g_enc_destroy((OpusEncoder*)(uintptr_t)handle);
    }
}

int32_t sanguicord_opus_encode(uint64_t handle, const int16_t* pcm, size_t pcm_len,
    int32_t frame_size, uint8_t* out, size_t out_cap) {
    if (handle == 0 || !g_encode || !pcm || !out || frame_size <= 0 || pcm_len < (size_t)frame_size) {
        return -1;
    }
    if (out_cap > 0x7FFFFFFF) out_cap = 0x7FFFFFFF;
    return g_encode((OpusEncoder*)(uintptr_t)handle, pcm, (int)frame_size, out, (int32_t)out_cap);
}

uint64_t sanguicord_opus_decoder_create(int32_t sample_rate, int32_t channels, int32_t* err_out) {
    if (!g_dec_create) {
        if (err_out) *err_out = -1000;
        return 0;
    }
    int err = 0;
    OpusDecoder* dec = g_dec_create(sample_rate, (int)channels, &err);
    if (err_out) *err_out = (int32_t)err;
    return (uint64_t)(uintptr_t)dec;
}

void sanguicord_opus_decoder_destroy(uint64_t handle) {
    if (handle != 0 && g_dec_destroy) {
        g_dec_destroy((OpusDecoder*)(uintptr_t)handle);
    }
}

int32_t sanguicord_opus_decode(uint64_t handle, const uint8_t* data, size_t data_len,
    int16_t* pcm_out, size_t pcm_cap, int32_t frame_size, int32_t fec) {
    if (handle == 0 || !g_decode || !pcm_out || frame_size <= 0 || pcm_cap < (size_t)frame_size) {
        return -1;
    }
    if (data_len > 0x7FFFFFFF) return -1;
    return (int32_t)g_decode((OpusDecoder*)(uintptr_t)handle, data, (int32_t)data_len,
        pcm_out, (int)frame_size, (int)fec);
}
