from fastapi import APIRouter, Depends, Request
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.errors import AuthenticationError
from app.core.security import create_access_token, hash_password, verify_password
from app.db.session import get_db
from app.models import User
from app.schemas import LoginRequest, TokenResponse, UserOut
from app.services import audit, login_throttle

router = APIRouter(prefix="/auth", tags=["auth"])

# Used to equalise timing when the e-mail does not exist (mitigates user enumeration).
_DUMMY_HASH = hash_password("timing-equaliser-1")


def _authenticate(db: Session, email: str, password: str, http: Request) -> TokenResponse:
    user = db.scalar(select(User).where(func.lower(User.email) == email.lower()))
    login_throttle.check(db, email.lower(), user, audit.client_ip(http))
    ok = verify_password(password, user.password_hash if user else _DUMMY_HASH)
    if not user or not ok or not user.is_active:
        audit.record(
            db,
            action="auth.login_failed",
            entity_type="user",
            entity_id=user.id if user else None,
            http_request=http,
            details={"email": email.lower()},
        )
        db.commit()
        raise AuthenticationError("Invalid email or password")
    token, expires_in = create_access_token(str(user.id), user.role.value)
    audit.record(db, action="auth.login", entity_type="user", entity_id=user.id, actor=user, http_request=http)
    db.commit()
    return TokenResponse(access_token=token, expires_in=expires_in, user=UserOut.model_validate(user))


@router.post("/login", response_model=TokenResponse)
def login(body: LoginRequest, request: Request, db: Session = Depends(get_db)):
    return _authenticate(db, body.email, body.password, request)


@router.post(
    "/token",
    response_model=TokenResponse,
    include_in_schema=True,
    summary="OAuth2 password flow (used by the Swagger 'Authorize' button)",
)
def token(request: Request, form: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    return _authenticate(db, form.username, form.password, request)


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)):
    return user
