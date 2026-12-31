from redis import exceptions as redis_exceptions
from sqlalchemy import exc as sa_exc

TRANSIENT_ERRORS: tuple[type[BaseException], ...] = (
    ConnectionError,
    TimeoutError,
    sa_exc.OperationalError,
    sa_exc.InterfaceError,
    redis_exceptions.ConnectionError,
    redis_exceptions.TimeoutError,
)
