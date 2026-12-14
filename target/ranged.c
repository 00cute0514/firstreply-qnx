#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/iofunc.h>
#include <sys/dispatch.h>
#include <secpol/secpol.h>

#define DEVICE "/dev/range"

static char sample[] = "range_mm=420\n";

static int serve_read(resmgr_context_t *ctp, io_read_t *msg, RESMGR_OCB_T *ocb)
{
    int status = iofunc_read_verify(ctp, msg, ocb, NULL);
    if (status != EOK) return status;
    if ((msg->i.xtype & _IO_XTYPE_MASK) != _IO_XTYPE_NONE) return ENOSYS;
    if (ocb->offset < 0) return EINVAL;

    size_t count = 0;
    if (ocb->offset < ocb->attr->nbytes) {
        size_t available = (size_t)(ocb->attr->nbytes - ocb->offset);
        size_t requested = _IO_READ_GET_NBYTES(msg);
        count = requested < available ? requested : available;
    }
    if (count) {
        SETIOV(ctp->iov, sample + ocb->offset, count);
        ocb->offset += count;
        ocb->attr->flags |= IOFUNC_ATTR_ATIME;
    }
    _IO_SET_READ_NBYTES(ctp, count);
    return _RESMGR_NPARTS(count ? 1 : 0);
}

int main(void)
{
    dispatch_t *d = dispatch_create_channel(-1, DISPATCH_FLAG_NOLOCK);
    if (!d) {
        perror("dispatch_create_channel");
        return EXIT_FAILURE;
    }
    static resmgr_connect_funcs_t connect;
    static resmgr_io_funcs_t io;
    static iofunc_attr_t node;
    resmgr_attr_t limits = {0};
    limits.nparts_max = 1;
    limits.msg_max_size = 2048;
    iofunc_func_init(_RESMGR_CONNECT_NFUNCS, &connect, _RESMGR_IO_NFUNCS, &io);
    io.read = serve_read;
    io.read64 = serve_read;
    iofunc_attr_init(&node, S_IFNAM | 0444, NULL, NULL);
    node.nbytes = sizeof(sample) - 1;

    if (secpol_resmgr_attach(NULL, d, &limits, DEVICE, _FTYPE_ANY, 0,
                             &connect, &io, &node, NULL) == -1) {
        perror("secpol_resmgr_attach");
        return EXIT_FAILURE;
    }
    dispatch_context_t *ctx = dispatch_context_alloc(d);
    if (!ctx) {
        perror("dispatch_context_alloc");
        return EXIT_FAILURE;
    }
    for (;;) {
        dispatch_context_t *event = dispatch_block(ctx);
        if (!event) {
            if (errno == EINTR) continue;
            perror("dispatch_block");
            return EXIT_FAILURE;
        }
        ctx = event;
        dispatch_handler(ctx);
    }
}
