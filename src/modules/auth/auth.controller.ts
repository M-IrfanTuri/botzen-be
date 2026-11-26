import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Request } from "express";
import {
  AuthenticatedUser,
  CurrentUser,
} from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { AuthService, RequestMetadata } from "./auth.service";
import {
  ChangePasswordDto,
  DeleteAccountDto,
  ForgotPasswordDto,
  InviteTeamMemberDto,
  RefreshTokenDto,
  ResetPasswordDto,
  Toggle2FaDto,
  UpdateTeamMemberRoleDto,
} from "./dto/auth-security.dto";
import { LoginDto } from "./dto/login.dto";
import { SignupDto } from "./dto/signup.dto";
import { UpdateProfileDto } from "./dto/update-profile.dto";
import {
  AuthRateLimit,
  AuthRateLimitGuard,
} from "./guards/auth-rate-limit.guard";

@ApiTags("Auth")
@Controller("auth")
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @UseGuards(AuthRateLimitGuard)
  @AuthRateLimit("signup")
  @Post("signup")
  @ApiOperation({
    summary:
      "Register a new user, initialize workspace, and issue session tokens",
  })
  signup(@Body() dto: SignupDto, @Req() req: Request) {
    return this.authService.signup(dto, this.extractMeta(req));
  }

  @Public()
  @UseGuards(AuthRateLimitGuard)
  @AuthRateLimit("login")
  @HttpCode(HttpStatus.OK)
  @Post("login")
  @ApiOperation({
    summary:
      "Authenticate user with brute-force lockout protection and issue session tokens",
  })
  login(@Body() dto: LoginDto, @Req() req: Request) {
    return this.authService.login(dto, this.extractMeta(req));
  }

  @Public()
  @UseGuards(AuthRateLimitGuard)
  @AuthRateLimit("refresh")
  @HttpCode(HttpStatus.OK)
  @Post("refresh")
  @ApiOperation({
    summary:
      "Rotate refresh token and issue a fresh access token with reuse detection",
  })
  refresh(@Body() dto: RefreshTokenDto, @Req() req: Request) {
    return this.authService.refreshSession(dto, this.extractMeta(req));
  }

  @Public()
  @UseGuards(AuthRateLimitGuard)
  @AuthRateLimit("reset")
  @HttpCode(HttpStatus.OK)
  @Post("forgot-password")
  @ApiOperation({
    summary: "Request a time-limited cryptographic password reset token",
  })
  forgotPassword(@Body() dto: ForgotPasswordDto, @Req() req: Request) {
    return this.authService.forgotPassword(dto, this.extractMeta(req));
  }

  @Public()
  @UseGuards(AuthRateLimitGuard)
  @AuthRateLimit("reset")
  @HttpCode(HttpStatus.OK)
  @Post("reset-password")
  @ApiOperation({
    summary:
      "Reset password using a valid one-time reset token and revoke active sessions",
  })
  resetPassword(@Body() dto: ResetPasswordDto, @Req() req: Request) {
    return this.authService.resetPassword(dto, this.extractMeta(req));
  }

  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @Post("logout")
  @ApiOperation({ summary: "Revoke current authenticated session immediately" })
  logout(
    @CurrentUser() user: AuthenticatedUser | null,
    @Body("refreshToken") refreshToken?: string,
  ) {
    const authUser = this.requireUser(user);
    return this.authService.logout(
      authUser.id,
      authUser.sessionId,
      refreshToken,
    );
  }

  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @Post("logout-all")
  @ApiOperation({
    summary: "Revoke all other signed-in sessions across devices",
  })
  logoutAllOtherSessions(@CurrentUser() user: AuthenticatedUser | null) {
    const authUser = this.requireUser(user);
    return this.authService.logoutAllOtherSessions(
      authUser.id,
      authUser.sessionId,
    );
  }

  @ApiBearerAuth()
  @Get("sessions")
  @ApiOperation({
    summary: "List all active device sessions for the current user",
  })
  getSessions(@CurrentUser() user: AuthenticatedUser | null) {
    const authUser = this.requireUser(user);
    return this.authService.getSessions(authUser.id, authUser.sessionId);
  }

  @ApiBearerAuth()
  @Get("audit-logs")
  @ApiOperation({
    summary:
      "List recent security and authentication audit logs for the current user",
  })
  getAuditLogs(
    @CurrentUser() user: AuthenticatedUser | null,
    @Query("limit") limit?: string,
  ) {
    const authUser = this.requireUser(user);
    const parsedLimit = limit ? Number.parseInt(limit, 10) : 15;
    return this.authService.getAuditLogs(
      authUser.id,
      Number.isFinite(parsedLimit) ? parsedLimit : 15,
    );
  }

  @ApiBearerAuth()
  @Delete("sessions/:sessionId")
  @ApiOperation({ summary: "Revoke a specific active device session" })
  revokeSession(
    @CurrentUser() user: AuthenticatedUser | null,
    @Param("sessionId") sessionId: string,
  ) {
    const authUser = this.requireUser(user);
    return this.authService.revokeSession(authUser.id, sessionId);
  }

  @ApiBearerAuth()
  @Get("me")
  @ApiOperation({ summary: "Get current authenticated user profile" })
  getMe(@CurrentUser() user: AuthenticatedUser | null) {
    const authUser = this.requireUser(user);
    return this.authService.getMe(authUser.id);
  }

  @ApiBearerAuth()
  @Patch("profile")
  @ApiOperation({
    summary: "Update current authenticated user profile details",
  })
  updateProfile(
    @CurrentUser() user: AuthenticatedUser | null,
    @Body() dto: UpdateProfileDto,
  ) {
    const authUser = this.requireUser(user);
    return this.authService.updateProfile(authUser.id, dto);
  }

  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  @Post("change-password")
  @ApiOperation({
    summary:
      "Verify current password, set new strong password, and revoke other sessions",
  })
  changePassword(
    @CurrentUser() user: AuthenticatedUser | null,
    @Body() dto: ChangePasswordDto,
    @Req() req: Request,
  ) {
    const authUser = this.requireUser(user);
    return this.authService.changePassword(
      authUser.id,
      authUser.sessionId,
      dto,
      this.extractMeta(req),
    );
  }

  @ApiBearerAuth()
  @Patch("2fa")
  @ApiOperation({
    summary: "Enable or disable Two-Factor Authentication on the account",
  })
  toggleTwoFactor(
    @CurrentUser() user: AuthenticatedUser | null,
    @Body() dto: Toggle2FaDto,
  ) {
    const authUser = this.requireUser(user);
    return this.authService.toggleTwoFactor(authUser.id, dto);
  }

  @ApiBearerAuth()
  @Get("team")
  @ApiOperation({ summary: "List team members in the current workspace" })
  getTeamMembers(
    @CurrentUser() user: AuthenticatedUser | null,
    @Query("workspaceId") workspaceId?: string,
  ) {
    const authUser = this.requireUser(user);
    return this.authService.getTeamMembers(
      authUser.id,
      workspaceId || authUser.activeWorkspaceId,
    );
  }

  @ApiBearerAuth()
  @Post("team/invite")
  @ApiOperation({
    summary: "Invite a collaborator to the workspace (Owner/Admin only)",
  })
  inviteTeamMember(
    @CurrentUser() user: AuthenticatedUser | null,
    @Body() dto: InviteTeamMemberDto,
  ) {
    const authUser = this.requireUser(user);
    return this.authService.inviteTeamMember(authUser.id, dto);
  }

  @ApiBearerAuth()
  @Patch("team/:memberId")
  @ApiOperation({
    summary: "Update a team member role in the workspace (Owner/Admin only)",
  })
  updateTeamMemberRole(
    @CurrentUser() user: AuthenticatedUser | null,
    @Param("memberId") memberId: string,
    @Body() dto: UpdateTeamMemberRoleDto,
    @Query("workspaceId") workspaceId?: string,
  ) {
    const authUser = this.requireUser(user);
    return this.authService.updateTeamMemberRole(
      authUser.id,
      memberId,
      dto,
      workspaceId || authUser.activeWorkspaceId,
    );
  }

  @ApiBearerAuth()
  @Delete("team/:memberId")
  @ApiOperation({
    summary: "Remove a team member from the workspace (Owner/Admin only)",
  })
  removeTeamMember(
    @CurrentUser() user: AuthenticatedUser | null,
    @Param("memberId") memberId: string,
    @Query("workspaceId") workspaceId?: string,
  ) {
    const authUser = this.requireUser(user);
    return this.authService.removeTeamMember(
      authUser.id,
      memberId,
      workspaceId || authUser.activeWorkspaceId,
    );
  }

  @ApiBearerAuth()
  @Delete("account")
  @ApiOperation({
    summary: "Permanently delete user account and owned workspaces",
  })
  deleteAccount(
    @CurrentUser() user: AuthenticatedUser | null,
    @Body() dto: DeleteAccountDto,
    @Req() req: Request,
  ) {
    const authUser = this.requireUser(user);
    return this.authService.deleteAccount(
      authUser.id,
      dto,
      this.extractMeta(req),
    );
  }

  private requireUser(user: AuthenticatedUser | null): AuthenticatedUser {
    if (!user || !user.id) {
      throw new UnauthorizedException("Authenticated user session is required");
    }
    return user;
  }

  private extractMeta(req: Request): RequestMetadata {
    const forwarded = req.headers?.["x-forwarded-for"];
    const ipAddress =
      (typeof forwarded === "string" ? forwarded.split(",")[0].trim() : null) ||
      req.ip ||
      req.socket?.remoteAddress ||
      null;
    const userAgent =
      typeof req.headers?.["user-agent"] === "string"
        ? req.headers["user-agent"]
        : null;
    return { ipAddress, userAgent };
  }
}
