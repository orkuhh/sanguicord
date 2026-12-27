#include <stdatomic.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#if defined(_WIN32) || defined(_WIN64)
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
typedef HMODULE dyn_lib_t;
static dyn_lib_t open_lib(const char* name) {
    int needed = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, name, -1, NULL, 0);
    if (needed <= 0) return NULL;
    wchar_t* wpath = (wchar_t*)malloc((size_t)needed * sizeof(wchar_t));
    if (!wpath) return NULL;
    if (MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, name, -1, wpath, needed) <= 0) {
        free(wpath);
        return NULL;
    }
    dyn_lib_t lib = LoadLibraryW(wpath);
    free(wpath);
    return lib;
}
static void* find_sym(dyn_lib_t lib, const char* sym) { return (void*)GetProcAddress(lib, sym); }
static void close_lib(dyn_lib_t lib) { if (lib) FreeLibrary(lib); }
static SRWLOCK g_opus_lock = SRWLOCK_INIT;
static void opus_lock(void) { AcquireSRWLockExclusive(&g_opus_lock); }
static void opus_unlock(void) { ReleaseSRWLockExclusive(&g_opus_lock); }
#else
#include <dlfcn.h>
#include <pthread.h>
typedef void* dyn_lib_t;
static dyn_lib_t open_lib(const char* name) { return dlopen(name, RTLD_NOW | RTLD_LOCAL); }
static void* find_sym(dyn_lib_t lib, const char* sym) { return dlsym(lib, sym); }
static void close_lib(dyn_lib_t lib) { if (lib) dlclose(lib); }
static pthread_mutex_t g_opus_lock = PTHREAD_MUTEX_INITIALIZER;
static void opus_lock(void) { pthread_mutex_lock(&g_opus_lock); }
static void opus_unlock(void) { pthread_mutex_unlock(&g_opus_lock); }
#endif

typedef struct OpusEncoder OpusEncoder;
typedef struct OpusDecoder OpusDecoder;

typedef OpusEncoder* (*fn_opus_encoder_create)(int32_t fs, int channels, int app, int* err);
typedef void (*fn_opus_encoder_destroy)(OpusEncoder* st);
typedef int32_t (*fn_opus_encode)(OpusEncoder* st, const int16_t* pcm, int frame_size,
    unsigned char* data, int32_t max_data_bytes);
typedef OpusDecoder* (*fn_opus_decoder_create)(int32_t fs, int channels, int* err);
typedef void (*fn_opus_decoder_destroy)(OpusDecoder* st);
typedef int (*fn_opus_decode)(OpusDecoder* st, const unsigned char* data, int32_t len,
    int16_t* pcm, int frame_size, int decode_fec);

static atomic_int_least32_t g_opus_ready = 0;
static dyn_lib_t g_opus_lib = NULL;
static fn_opus_encoder_create g_enc_create = NULL;
static fn_opus_encoder_destroy g_enc_destroy = NULL;
static fn_opus_encode g_encode = NULL;
static fn_opus_decoder_create g_dec_create = NULL;
static fn_opus_decoder_destroy g_dec_destroy = NULL;
static fn_opus_decode g_decode = NULL;

typedef struct {
    uint64_t token;
    void* ptr;
    int32_t channels;
    uint8_t is_encoder;
} opus_entry_t;

static opus_entry_t* g_entries = NULL;
static size_t g_entry_count = 0;
static size_t g_entry_cap = 0;
static uint64_t g_next_token = 1;

static uint64_t register_handle_locked(void* ptr, int32_t channels, uint8_t is_encoder) {
    if (!ptr || channels < 1 || channels > 2) return 0;
    if (g_entry_count == g_entry_cap) {
        size_t next_cap = g_entry_cap == 0 ? 16 : g_entry_cap * 2;
        if (next_cap < g_entry_cap || next_cap > SIZE_MAX / sizeof(opus_entry_t)) return 0;
        opus_entry_t* grown = (opus_entry_t*)realloc(g_entries, next_cap * sizeof(opus_entry_t));
        if (!grown) return 0;
        g_entries = grown;
        g_entry_cap = next_cap;
    }
    uint64_t token = g_next_token++;
    if (token == 0) token = g_next_token++;
    g_entries[g_entry_count].token = token;
    g_entries[g_entry_count].ptr = ptr;
    g_entries[g_entry_count].channels = channels;
    g_entries[g_entry_count].is_encoder = is_encoder;
    g_entry_count++;
    return token;
}

static bool lookup_handle_locked(uint64_t token, uint8_t is_encoder, void** ptr_out, int32_t* ch_out) {
    if (token == 0) return false;
    for (size_t i = 0; i < g_entry_count; ++i) {
        if (g_entries[i].token == token && g_entries[i].is_encoder == is_encoder) {
            *ptr_out = g_entries[i].ptr;
            *ch_out = g_entries[i].channels;
            return true;
        }
    }
    return false;
}

static void* remove_handle_locked(uint64_t token, uint8_t is_encoder) {
    if (token == 0) return NULL;
    for (size_t i = 0; i < g_entry_count; ++i) {
        if (g_entries[i].token == token && g_entries[i].is_encoder == is_encoder) {
            void* ptr = g_entries[i].ptr;
            g_entries[i] = g_entries[--g_entry_count];
            return ptr;
        }
    }
    return NULL;
}

static int32_t bind_symbols_locked(dyn_lib_t lib) {
    fn_opus_encoder_create ec = (fn_opus_encoder_create)find_sym(lib, "opus_encoder_create");
    fn_opus_encoder_destroy ed = (fn_opus_encoder_destroy)find_sym(lib, "opus_encoder_destroy");
    fn_opus_encode en = (fn_opus_encode)find_sym(lib, "opus_encode");
    fn_opus_decoder_create dc = (fn_opus_decoder_create)find_sym(lib, "opus_decoder_create");
    fn_opus_decoder_destroy dd = (fn_opus_decoder_destroy)find_sym(lib, "opus_decoder_destroy");
    fn_opus_decode de = (fn_opus_decode)find_sym(lib, "opus_decode");
    if (!ec || !ed || !en || !dc || !dd || !de) {
        return -2;
    }
    // Never unload a live shared library whose codec handles may still exist.
    if (g_opus_lib != NULL) {
        return (g_opus_lib == lib) ? 0 : -1;
    }
    g_enc_create = ec;
    g_enc_destroy = ed;
    g_encode = en;
    g_dec_create = dc;
    g_dec_destroy = dd;
    g_decode = de;
    g_opus_lib = lib;
    atomic_store_explicit(&g_opus_ready, 1, memory_order_release);
    return 0;
}

int32_t sanguicord_opus_load(const uint8_t* path, size_t path_len) {
    opus_lock();
    if (path && path_len > 0) {
        if (memchr(path, '\0', path_len) != NULL) { opus_unlock(); return -1; }
        char* cpath = (char*)malloc(path_len + 1);
        if (!cpath) { opus_unlock(); return -1; }
        memcpy(cpath, path, path_len);
        cpath[path_len] = '\0';
        dyn_lib_t lib = open_lib(cpath);
        free(cpath);
        if (!lib) { opus_unlock(); return -1; }
        if (g_opus_lib != NULL) {
            int32_t rc = (lib == g_opus_lib) ? 0 : -1;
            close_lib(lib);
            opus_unlock();
            return rc;
        }
        int32_t rc = bind_symbols_locked(lib);
        if (rc != 0) close_lib(lib);
        opus_unlock();
        return rc;
    }
    if (g_opus_lib != NULL) { opus_unlock(); return 0; }
#if defined(_WIN32) || defined(_WIN64)
    const char* candidates[] = { "opus.dll", "libopus-0.dll", "libopus.dll", NULL };
#elif defined(__APPLE__)
    const char* candidates[] = { "libopus.0.dylib", "libopus.dylib", "/opt/homebrew/lib/libopus.dylib", NULL };
#else
    const char* candidates[] = { "libopus.so.0", "libopus.so", NULL };
#endif
    int32_t probe_rc = -1;
    for (int i = 0; candidates[i] != NULL; ++i) {
        dyn_lib_t lib = open_lib(candidates[i]);
        if (lib) {
            int32_t rc = bind_symbols_locked(lib);
            if (rc == 0) { opus_unlock(); return 0; }
            if (rc == -2) probe_rc = -2;
            close_lib(lib);
        }
    }
    opus_unlock();
    return probe_rc;
}

int32_t sanguicord_opus_is_loaded(void) {
    return atomic_load_explicit(&g_opus_ready, memory_order_acquire) != 0 ? 1 : 0;
}

uint64_t sanguicord_opus_encoder_create(int32_t sample_rate, int32_t channels, int32_t application, int32_t* err_out) {
    opus_lock();
    if (!g_enc_create) {
        if (err_out) *err_out = -1000;
        opus_unlock();
        return 0;
    }
    if (channels < 1 || channels > 2) {
        if (err_out) *err_out = -1;
        opus_unlock();
        return 0;
    }
    int err = 0;
    OpusEncoder* enc = g_enc_create(sample_rate, (int)channels, (int)application, &err);
    if (err_out) *err_out = (int32_t)err;
    if (!enc) { opus_unlock(); return 0; }
    uint64_t token = register_handle_locked(enc, channels, 1);
    if (token == 0) {
        g_enc_destroy(enc);
        if (err_out) *err_out = -1;
    }
    opus_unlock();
    return token;
}

void sanguicord_opus_encoder_destroy(uint64_t handle) {
    opus_lock();
    OpusEncoder* enc = (OpusEncoder*)remove_handle_locked(handle, 1);
    if (enc && g_enc_destroy) g_enc_destroy(enc);
    opus_unlock();
}

int32_t sanguicord_opus_encode(uint64_t handle, const int16_t* pcm, size_t pcm_len,
    int32_t frame_size, uint8_t* out, size_t out_cap) {
    if (!pcm || !out || frame_size <= 0) return -1;
    opus_lock();
    void* ptr = NULL;
    int32_t channels = 0;
    if (!g_encode || !lookup_handle_locked(handle, 1, &ptr, &channels)) {
        opus_unlock();
        return -1;
    }
    if ((size_t)frame_size > SIZE_MAX / (size_t)channels ||
        pcm_len < (size_t)frame_size * (size_t)channels) {
        opus_unlock();
        return -1;
    }
    if (out_cap > 0x7FFFFFFF) out_cap = 0x7FFFFFFF;
    int32_t rc = g_encode((OpusEncoder*)ptr, pcm, (int)frame_size, out, (int32_t)out_cap);
    opus_unlock();
    return rc;
}

uint64_t sanguicord_opus_decoder_create(int32_t sample_rate, int32_t channels, int32_t* err_out) {
    opus_lock();
    if (!g_dec_create) {
        if (err_out) *err_out = -1000;
        opus_unlock();
        return 0;
    }
    if (channels < 1 || channels > 2) {
        if (err_out) *err_out = -1;
        opus_unlock();
        return 0;
    }
    int err = 0;
    OpusDecoder* dec = g_dec_create(sample_rate, (int)channels, &err);
    if (err_out) *err_out = (int32_t)err;
    if (!dec) { opus_unlock(); return 0; }
    uint64_t token = register_handle_locked(dec, channels, 0);
    if (token == 0) {
        g_dec_destroy(dec);
        if (err_out) *err_out = -1;
    }
    opus_unlock();
    return token;
}

void sanguicord_opus_decoder_destroy(uint64_t handle) {
    opus_lock();
    OpusDecoder* dec = (OpusDecoder*)remove_handle_locked(handle, 0);
    if (dec && g_dec_destroy) g_dec_destroy(dec);
    opus_unlock();
}

int32_t sanguicord_opus_decode(uint64_t handle, const uint8_t* data, size_t data_len,
    int16_t* pcm_out, size_t pcm_cap, int32_t frame_size, int32_t fec) {
    if (!pcm_out || frame_size <= 0 || (!data && data_len > 0) || data_len > 0x7FFFFFFF) return -1;
    opus_lock();
    void* ptr = NULL;
    int32_t channels = 0;
    if (!g_decode || !lookup_handle_locked(handle, 0, &ptr, &channels)) {
        opus_unlock();
        return -1;
    }
    if ((size_t)frame_size > SIZE_MAX / (size_t)channels ||
        pcm_cap < (size_t)frame_size * (size_t)channels) {
        opus_unlock();
        return -1;
    }
    int32_t rc = (int32_t)g_decode((OpusDecoder*)ptr, data, (int32_t)data_len,
        pcm_out, (int)frame_size, (int)fec);
    opus_unlock();
    return rc;
}
