#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>
#include <unistd.h>

#define DEVICE "/dev/range"

static long long micros(void)
{
    struct timespec ts;
    if (clock_gettime(CLOCK_MONOTONIC, &ts) != 0) {
        perror("clock_gettime");
        exit(EXIT_FAILURE);
    }
    return (long long)ts.tv_sec * 1000000 + ts.tv_nsec / 1000;
}

int main(void)
{
    char buffer[128];
    long long start = micros();
    int fd = open(DEVICE, O_RDONLY);
    int error = errno;
    long long opened = micros();
    ssize_t count = -1;
    long long end = opened;
    if (fd >= 0) {
        count = read(fd, buffer, sizeof(buffer));
        error = errno;
        end = micros();
        close(fd);
    }
    printf("FR1 %lld probe " DEVICE " 0\n", start);
    if (fd >= 0) printf("FR1 %lld opened " DEVICE " 0\n", opened);
    if (count <= 0) {
        printf("FR1 %lld failed " DEVICE " %d\n", end, count == 0 ? 0 : error);
        return EXIT_FAILURE;
    }
    printf("FR1 %lld reply " DEVICE " %ld\n", end, (long)count);
    fprintf(stderr, "%.*s", (int)count, buffer);
    return EXIT_SUCCESS;
}
